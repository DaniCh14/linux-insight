"""Synthetic launcher checks using the desktop Python bindings."""

import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

session = runpy.run_path(str(Path(__file__).resolve().parents[1] / "session.py"))
helpers = session["main"].__globals__
dashboard = session["DASHBOARD"]


class SessionTests(unittest.TestCase):
    def test_focus_setup_before_opening_picker(self):
        app, page, button = Mock(), Mock(), Mock()
        events = []
        button.do_action.side_effect = lambda _: events.append("click") or False
        with patch.dict(
            helpers,
            wait=Mock(return_value=button),
            installed=Mock(return_value=False),
            activate=lambda *_: events.append("focus") or True,
            document=Mock(return_value=page),
            picker=Mock(return_value=None),
        ):
            with self.assertRaisesRegex(RuntimeError, "Cannot open picker"):
                session["load"](app, page)
            self.assertEqual(events, ["focus", "click"])
            helpers["document"].return_value = None
            with self.assertRaisesRegex(RuntimeError, "Cannot focus setup"):
                session["load"](app, page)
            button.do_action.assert_called_once_with(0)

    def test_dashboard_addresses(self):
        matches = session["matches"]
        self.assertTrue(matches(dashboard, dashboard))
        self.assertTrue(matches(dashboard + "#processes?search=test", dashboard))
        self.assertFalse(matches(dashboard + "unrelated", dashboard))
        self.assertFalse(matches("http://127.0.0.1:4173/", dashboard))

    def test_reuse_and_refresh_only_after_install(self):
        button = Mock()
        button.get_attributes.return_value = {"id": "reload-button"}
        app, page = Mock(), Mock()
        with patch.dict(
            helpers,
            find_page=Mock(return_value=page),
            activate=Mock(return_value=True),
            frame_of=Mock(),
            controls=Mock(return_value=[button]),
            new_window=Mock(),
        ):
            session["show_dashboard"](app, False)
            button.do_action.assert_not_called()
            session["show_dashboard"](app, True)
            button.do_action.assert_called_once_with(0)
            helpers["new_window"].assert_not_called()

    def test_restore_window_before_waiting_for_visible_document(self):
        app, frame, tab, page = [Mock() for _ in range(4)]
        tab.get_role_name.return_value = "page tab"
        tab.get_name.return_value = "Process Manager"
        with patch.dict(
            helpers,
            children=Mock(return_value=[frame]),
            controls=Mock(return_value=[tab]),
            document=Mock(side_effect=[None, None, page]),
            activate=Mock(return_value=True),
        ):
            found = session["find_page"](app, session["MANAGER"], "Process Manager")
            helpers["activate"].assert_called_once_with(app, tab)
            self.assertIs(found, page)

    def test_keep_manager_visible(self):
        app = Mock()
        with patch.dict(helpers, find_page=Mock(return_value=None), new_window=Mock()):
            session["show_dashboard"](app, False)
            helpers["new_window"].assert_called_once_with(app, dashboard)

    def test_startup_waits_for_requested_manager_even_on_timeout(self):
        with patch.dict(
            helpers, wait=Mock(side_effect=TimeoutError), new_window=Mock()
        ):
            with self.assertRaises(TimeoutError):
                session["show_manager"](Mock(), True)
            helpers["new_window"].assert_not_called()

    def test_open_only_missing_manager(self):
        app, page = Mock(), Mock()
        with patch.dict(
            helpers,
            find_page=Mock(side_effect=[page, None]),
            new_window=Mock(return_value=page),
            frame_of=Mock(),
            activate=Mock(),
        ):
            session["show_manager"](app, False)
            helpers["activate"].assert_called_once_with(app, page)
            helpers["new_window"].assert_not_called()
            session["show_manager"](app, False)
            helpers["new_window"].assert_called_once_with(app, session["MANAGER"])

    def test_temporary_tab_cleanup_on_install_failure(self):
        app, manager, frame, page = Mock(), Mock(), Mock(), Mock()
        previous = [Mock()]
        with patch.dict(
            helpers,
            document=Mock(return_value=None),
            activate=Mock(return_value=True),
            frame_of=Mock(return_value=frame),
            tabs=Mock(return_value=previous),
            subprocess=Mock(),
            wait=Mock(return_value=page),
            load=Mock(side_effect=TimeoutError),
            close_setup=Mock(),
        ):
            with self.assertRaises(TimeoutError):
                session["setup_extension"](app, manager)
            self.assertEqual(
                helpers["subprocess"].run.call_args.args[0],
                ["firefox", "--new-tab", session["DEBUG"]],
            )
            helpers["close_setup"].assert_called_once_with(app, frame, page, previous)

    def test_setup_cleanup_only_closes_new_selected_unchanged_tab(self):
        app, frame, page, manager, tab, button = [Mock() for _ in range(6)]
        button.get_role_name.return_value = "push button"
        button.get_name.return_value = "Close tab"
        selected = tab.get_state_set.return_value.contains
        selected.return_value = True
        with patch.dict(
            helpers,
            frame_of=Mock(return_value=frame),
            tabs=Mock(return_value=[manager, tab]),
            document=Mock(return_value=page),
            children=Mock(return_value=[button]),
        ):
            close = session["close_setup"]
            close(app, frame, page, [manager, tab])
            close(app, frame, page, [])
            close(app, Mock(), page, [manager])
            close(app, frame, Mock(), [manager])
            selected.return_value = False
            close(app, frame, page, [manager])
            button.do_action.assert_not_called()
            selected.return_value = True
            close(app, frame, page, [manager])
            button.do_action.assert_called_once_with(0)


if __name__ == "__main__":
    unittest.main()
