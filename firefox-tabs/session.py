"""Load the local add-on through Firefox's UI on an accessible X11 desktop."""

import subprocess
import sys
import time
from pathlib import Path

import gi
from Xlib import XK, X, display, protocol

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi as A
from gi.repository import GLib

DEBUG = "about:debugging#/runtime/this-firefox"
MANAGER = "about:processes?groupby=tab"
TITLES = {MANAGER: "Process Manager", DEBUG: "Debugging - Runtime / this-firefox"}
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


def document(frame, url):
    nodes = [frame]
    for role in ("panel", "scroll pane", "internal frame", "document web"):
        nodes = [c for n in nodes for c in children(n) if c.get_role_name() == role]
    return next(
        (
            n
            for n in nodes
            if n.get_state_set().contains(A.StateType.SHOWING)
            and n.get_document_attributes().get("DocURL") == url
        ),
        None,
    )


def frame_of(page):
    frame = page
    while frame.get_role_name() != "frame":
        frame = frame.get_parent()
    return frame


def activate(app, page):
    frame = frame_of(page)
    if frame.get_state_set().contains(A.StateType.ACTIVE):
        return True
    d = display.Display()
    root = d.screen().root
    try:
        for wid in root.get_full_property(
            d.intern_atom("_NET_CLIENT_LIST_STACKING"), 0
        ).value[::-1]:
            window = d.create_resource_object("window", wid)
            pid = window.get_full_property(d.intern_atom("_NET_WM_PID"), 0)
            if not pid or pid.value[0] != app.get_process_id():
                continue
            title = window.get_full_property(d.intern_atom("_NET_WM_NAME"), 0)
            if not title or title.value != frame.get_name().encode():
                continue
            root.send_event(
                protocol.event.ClientMessage(
                    window=window,
                    client_type=d.intern_atom("_NET_ACTIVE_WINDOW"),
                    data=(32, [2, X.CurrentTime, 0, 0, 0]),
                ),
                event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask,
            )
            d.sync()
            time.sleep(0.25)
            if frame.get_state_set().contains(A.StateType.ACTIVE):
                return True
        return False
    finally:
        d.close()


def controls(frame):
    for toolbar in children(frame):
        if toolbar.get_role_name() == "tool bar":
            yield from walk(toolbar)


def tabs(frame):
    return [node for node in controls(frame) if node.get_role_name() == "page tab"]


def find_page(frame, url):
    page = document(frame, url)
    if page:
        return page
    # Inactive tabs may have no accessible document until selected.
    for tab in tabs(frame):
        if tab.get_name() == TITLES[url] and tab.do_action(0):
            return wait(lambda: document(frame, url))
    return None


def visible_manager(app):
    for frame in children(app):
        if page := document(frame, MANAGER):
            return page


def open_tab(app, page, url):
    frame = frame_of(page)
    if not activate(app, page):
        raise RuntimeError("Cannot focus Firefox")
    subprocess.run(["firefox", "--new-tab", url], check=True, stdout=subprocess.DEVNULL)
    return wait(lambda: document(frame, url), 10)


def show_manager(app, starting):
    if starting:
        # The launcher already requested this window while starting Firefox.
        return wait(lambda: visible_manager(app), 15)
    for url in (MANAGER, DEBUG):
        for frame in children(app):
            if page := find_page(frame, url):
                return page if url == MANAGER else open_tab(app, page, MANAGER)
    subprocess.run(
        ["firefox", "--new-window", MANAGER], check=True, stdout=subprocess.DEVNULL
    )
    return wait(lambda: visible_manager(app), 10)


def setup_extension(app, manager):
    frame = frame_of(manager)
    debug = find_page(frame, DEBUG) or open_tab(app, manager, DEBUG)
    try:
        load(app, debug)
    finally:
        manager = find_page(frame, MANAGER)
        if not manager or not activate(app, manager):
            raise RuntimeError("Cannot restore Process Manager")
    return manager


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
    if not activate(app, page) or document(frame_of(page), DEBUG) != page:
        raise RuntimeError("Cannot focus setup")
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
    app = wait(browser, 12)
    manager = show_manager(app, "--starting" in sys.argv)
    page = setup_extension(app, manager)
    try:
        expand_groups(page)
    except (TimeoutError, GLib.Error):
        # A changing table must not prevent the API from binding to Firefox.
        pass
    print(app.get_process_id())


if __name__ == "__main__":
    main()
