"""Read Firefox's optional tab view using the desktop Python GI bindings."""

import hashlib
import json
import re
import sys
import time

DOCUMENT = "about:processes?groupby=tab"


def measure(label, unit):
    text = re.sub(r"[\s\u2066-\u2069]", "", label).replace(",", ".")
    if unit == "cpu" and text == "idle":
        return 0
    match = re.fullmatch(r"(\d{1,4}(?:\.\d{1,3})?)(%|[KMGT]?B)", text)
    if not match:
        return None
    amount, suffix = match.groups()
    if unit == "cpu":
        return float(amount) if suffix == "%" and float(amount) <= 100 else None
    if suffix == "%":
        return None
    return round(float(amount) * 1024 ** ["B", "KB", "MB", "GB", "TB"].index(suffix))


def estimates(rows, nonce):
    results = {}
    for title, memory, cpu in rows:
        if not title:
            continue
        key = hashlib.sha256((nonce + title).encode()).hexdigest()
        results.setdefault(key, []).append(
            {
                "cpu": measure(cpu, "cpu"),
                "ram": measure(memory, "ram"),
                "below": cpu.replace(" ", "").replace(",", ".") == "<0.01%",
            }
        )
    # Retain missing siblings so the client can check group size and coverage.
    return {
        key: readings
        for key, readings in results.items()
        if any(
            value["cpu"] is not None or value["ram"] is not None or value["below"]
            for value in readings
        )
    }


def children(node):
    for index in range(node.get_child_count()):
        child = node.get_child_at_index(index)
        if child:
            yield child


def tables(node, path):
    if not path:
        yield node
        return
    for child in children(node):
        if child.get_role_name() != path[0]:
            continue
        if (
            path[0] == "document web"
            and child.get_document_attributes().get("DocURL") != DOCUMENT
        ):
            continue
        yield from tables(child, path[1:])


def tab_rows(table):
    for row in (item for group in children(table) for item in children(group)):
        if row.get_attributes().get("class") not in {"tab-row", "tab-row child-row"}:
            continue
        cells = list(children(row))
        if len(cells) != 5:
            continue
        button = cells[1].get_child_at_index(0)
        if button and "name-link" in button.get_attributes().get("class", "").split():
            yield button.get_name(), cells[2].get_name(), cells[3].get_name()


def snapshot(pid, nonce):
    import gi

    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi

    Atspi.set_timeout(200, 400)
    path = (
        "panel",
        "scroll pane",
        "internal frame",
        "document web",
        "section",
        "table",
    )
    for app in children(Atspi.get_desktop(0)):
        if app.get_process_id() != pid or app.get_name().lower() != "firefox":
            continue
        for frame in children(app):
            if frame.get_state_set().contains(Atspi.StateType.ICONIFIED):
                continue
            for table in tables(frame, path):
                if table.get_n_columns() == 5 and table.get_state_set().contains(
                    Atspi.StateType.SHOWING
                ):
                    return {
                        "at": time.time(),
                        "rows": estimates(tab_rows(table), nonce),
                    }
    return None


if __name__ == "__main__":
    print(json.dumps(snapshot(int(sys.argv[1]), sys.argv[2])))
