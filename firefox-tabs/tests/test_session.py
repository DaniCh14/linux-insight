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

    def test_keep_manager_visible(self):
        app = Mock()
        with patch.dict(helpers, find_page=Mock(return_value=None), new_window=Mock()):
            session["show_dashboard"](app, False)
            helpers["new_window"].assert_called_once_with(app, dashboard)

    def test_setup_cleanup_requires_one_tab_and_unchanged_document(self):
        app, page, tab, button = Mock(), Mock(), Mock(), Mock()
        tab.get_role_name.return_value = "page tab"
        button.get_role_name.return_value = "push button"
        button.get_name.return_value = "Close tab"
        with patch.dict(
            helpers,
            frame_of=Mock(),
            controls=Mock(return_value=[tab, tab]),
            document=Mock(return_value=page),
            children=Mock(return_value=[button]),
        ):
            session["close_setup"](app, page)
            helpers["controls"].return_value = [tab]
            helpers["document"].return_value = None
            session["close_setup"](app, page)
            button.do_action.assert_not_called()
            helpers["document"].return_value = page
            session["close_setup"](app, page)
            button.do_action.assert_called_once_with(0)


if __name__ == "__main__":
    unittest.main()
