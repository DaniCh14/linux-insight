"""Load the local add-on through Firefox's UI on an accessible X11 desktop."""

import os
import subprocess
import time
from pathlib import Path

import gi
from Xlib import XK, X, display, protocol

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi as A
from gi.repository import GLib

DEBUG = "about:debugging#/runtime/this-firefox"
MANAGER = "about:processes?groupby=tab"
PICKER = "Select manifest.json file or .xpi/.zip archive"
MANIFEST = Path(__file__).resolve().with_name("manifest.json")
A.set_timeout(300, 500)


def children(node):
    for i in range(node.get_child_count()):
        child = node.get_child_at_index(i)
        if child:
            yield child


def walk(node):
    yield node
    for child in children(node):
        yield from walk(child)


def wait(find, seconds=6):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        result = find()
        if result:
            return result
        time.sleep(0.2)
    raise TimeoutError("Firefox UI unavailable")


def browser():
    apps = [a for a in children(A.get_desktop(0)) if a.get_name() == "Firefox"]
    if len(apps) > 1:
        raise RuntimeError("Multiple Firefox sessions")
    return apps[0] if apps else None


def document(app, url):
    nodes = children(app)
    for role in ("panel", "scroll pane", "internal frame", "document web"):
        nodes = [c for n in nodes for c in children(n) if c.get_role_name() == role]
    return next(
        (
            n
            for n in nodes
            if n.get_state_set().contains(A.StateType.SHOWING)
            and A.Document.get_document_attributes(n).get("DocURL") == url
        ),
        None,
    )


def open_page(app, url):
    if page := document(app, url):
        return page
    subprocess.run(
        ["firefox", "--new-window", url], check=True, stdout=subprocess.DEVNULL
    )
    return wait(lambda: document(app, url))


def installed(page):
    return any(
        n.get_role_name() == "description value"
        and n.get_name() == "tabs@linux-insight.local"
        for n in walk(page)
    )


def picker(app):
    for owner in children(A.get_desktop(0)):
        if owner != app and owner.get_name() != "xdg-desktop-portal-gtk":
            continue
        for dialog in children(owner):
            if (
                dialog.get_role_name() == "file chooser"
                and dialog.get_name().startswith(PICKER)
                and dialog.get_state_set().contains(A.StateType.ACTIVE)
            ):
                return dialog


def location(dialog):
    return next(
        (
            n
            for n in walk(dialog)
            if n.get_role_name() == "text"
            and n.get_state_set().contains(A.StateType.FOCUSED)
        ),
        None,
    )


def show_location(dialog):
    # Send Ctrl+L only to the focused file chooser, never to the global keyboard.
    d = display.Display()
    window = d.get_input_focus().focus
    for _ in range(3):
        title = window.get_full_property(
            d.intern_atom("_NET_WM_NAME"), X.AnyPropertyType
        )
        pid = window.get_full_property(d.intern_atom("_NET_WM_PID"), X.AnyPropertyType)
        if (
            title
            and title.value.startswith(PICKER.encode())
            and pid
            and pid.value[0] == dialog.get_process_id()
        ):
            for event in (protocol.event.KeyPress, protocol.event.KeyRelease):
                window.send_event(
                    event(
                        time=X.CurrentTime,
                        root=d.screen().root,
                        window=window,
                        child=X.NONE,
                        root_x=1,
                        root_y=1,
                        event_x=1,
                        event_y=1,
                        state=X.ControlMask,
                        detail=d.keysym_to_keycode(XK.string_to_keysym("l")),
                        same_screen=1,
                    )
                )
            d.sync()
            return
        window = window.query_tree().parent
    raise RuntimeError("Picker lost focus")


def load(app, page):
    button = wait(
        lambda: next(
            (
                n
                for n in walk(page)
                if "qa-temporary-extension-install-button"
                in n.get_attributes().get("class", "").split()
            ),
            None,
        )
    )
    if installed(page):
        return
    if picker(app) or not button.do_action(0):
        raise RuntimeError("Cannot open picker")
    dialog = wait(lambda: picker(app))
    if not location(dialog):
        show_location(dialog)
    field = wait(lambda: location(dialog))
    if not field.set_text_contents(str(MANIFEST)):
        raise RuntimeError("Cannot fill picker")
    time.sleep(0.4)
    if picker(app) != dialog or A.Text.get_text(field, 0, -1) != str(MANIFEST):
        raise RuntimeError("Picker changed")
    select = next(
        n
        for n in walk(dialog)
        if n.get_role_name() == "push button" and n.get_name() in ("Select", "Open")
    )
    select.do_action(0)
    wait(lambda: installed(page))


def expand_groups(page):
    # Only the disclosure buttons expose the child rows used by the collector.
    # The same headers also contain checkboxes and unload buttons.
    def headers():
        return [
            row
            for section in children(page)
            if section.get_role_name() == "section"
            for table in children(section)
            if table.get_role_name() == "table" and table.get_n_columns() == 5
            for group in children(table)
            for row in children(group)
            if row.get_role_name() == "table row"
        ]

    for row in wait(headers):
        if row.get_attributes().get("class") != "site-header-row":
            continue
        for button in walk(row):
            if (
                button.get_role_name() == "push button"
                and "caret-icon" in button.get_attributes().get("class", "").split()
                and button.get_n_actions() == 1
                and button.get_action_name(0) == "press"
            ):
                button.do_action(0)
                break


def main():
    app = wait(browser)
    pid = app.get_process_id()
    marker = Path("/proc") / str(pid) / "stat"
    session = f"{pid}-{marker.read_text().split()[21]}"

    cache = Path(os.environ["XDG_RUNTIME_DIR"]) / "linux-insight-firefox"
    if not cache.exists() or cache.read_text() != session:
        load(app, open_page(app, DEBUG))
        cache.write_text(session)
    page = open_page(app, MANAGER)
    try:
        expand_groups(page)
    except (TimeoutError, GLib.Error):
        # A changing table must not prevent the API from binding to Firefox.
        pass
    print(pid)


if __name__ == "__main__":
    main()
