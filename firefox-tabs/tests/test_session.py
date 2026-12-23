"""Synthetic launcher checks using the desktop Python bindings."""

import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

session = runpy.run_path(str(Path(__file__).resolve().parents[1] / "session.py"))
helpers = session["main"].__globals__
manager = session["MANAGER"]
debug = session["DEBUG"]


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
            frame_of=Mock(),
            picker=Mock(return_value=None),
        ):
            with self.assertRaisesRegex(RuntimeError, "Cannot open picker"):
                session["load"](app, page)
            self.assertEqual(events, ["focus", "click"])
            helpers["document"].return_value = None
            with self.assertRaisesRegex(RuntimeError, "Cannot focus setup"):
                session["load"](app, page)
            button.do_action.assert_called_once_with(0)

    def test_startup_waits_without_retrying(self):
        with patch.dict(
            helpers, wait=Mock(side_effect=TimeoutError), subprocess=Mock()
        ):
            with self.assertRaises(TimeoutError):
                session["show_manager"](Mock(), True)
            helpers["subprocess"].run.assert_not_called()

    def test_only_new_session_needs_a_window(self):
        app = Mock()
        with patch.dict(
            helpers, children=Mock(return_value=[]), subprocess=Mock(), wait=Mock()
        ):
            session["show_manager"](app, False)
            self.assertEqual(
                helpers["subprocess"].run.call_args.args[0],
                ["firefox", "--new-window", manager],
            )

    def test_restore_missing_manager_next_to_setup(self):
        app, frame, page = Mock(), Mock(), Mock()
        with patch.dict(
            helpers,
            children=Mock(return_value=[frame]),
            find_page=Mock(side_effect=[None, page]),
            open_tab=Mock(),
        ):
            session["show_manager"](app, False)
            helpers["open_tab"].assert_called_once_with(app, page, manager)

    def test_reselect_manager_even_on_install_failure(self):
        app, frame, page = Mock(), Mock(), Mock()
        with patch.dict(
            helpers,
            frame_of=Mock(return_value=frame),
            find_page=Mock(side_effect=[None, page]),
            open_tab=Mock(),
            load=Mock(side_effect=TimeoutError),
            activate=Mock(return_value=True),
        ):
            with self.assertRaises(TimeoutError):
                session["setup_extension"](app, page)
            helpers["open_tab"].assert_called_once_with(app, page, debug)
            helpers["find_page"].assert_called_with(frame, manager)
            helpers["activate"].assert_called_once_with(app, page)

    def test_reuse_both_tabs(self):
        app, frame, page, setup = [Mock() for _ in range(4)]
        with patch.dict(
            helpers,
            children=Mock(return_value=[frame]),
            frame_of=Mock(return_value=frame),
            find_page=Mock(side_effect=[page, setup, page]),
            open_tab=Mock(),
            load=Mock(),
            activate=Mock(return_value=True),
        ):
            current = session["show_manager"](app, False)
            self.assertIs(session["setup_extension"](app, current), page)
            helpers["load"].assert_called_once_with(app, setup)
            helpers["open_tab"].assert_not_called()

    def test_inactive_tab_requires_matching_document_in_same_frame(self):
        frame, tab = Mock(), Mock()
        tab.get_name.return_value = session["TITLES"][debug]
        with patch.dict(
            helpers,
            document=Mock(return_value=None),
            tabs=Mock(return_value=[tab]),
            wait=lambda find: find(),
        ):
            self.assertIsNone(session["find_page"](frame, debug))
            tab.do_action.assert_called_once_with(0)
            helpers["document"].assert_called_with(frame, debug)


if __name__ == "__main__":
    unittest.main()
