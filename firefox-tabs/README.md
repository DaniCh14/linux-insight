# Linux Insight Tabs for Firefox

This optional local extension adds one row per matching Firefox tab in **Processes**. It works in the Firefox profile where you load it, including background tabs. Search any HTTP or HTTPS tab by hostname or title, including [GitHub](http://127.0.0.1:4173/#processes?search=github). Private windows, browser-internal pages and the dashboard are excluded.

Overview and Processes show site icons supplied as inline images by Firefox. If Firefox provides no usable inline source (including URL-only and over-128-KiB values), another visible tab from the same origin can supply the image within that query. The extension separates container IDs when available. Missing or undecodable images fall back to [bundled Simple Icons artwork](sites.js) for 35 domains, including [Hugging Face](http://127.0.0.1:4173/#processes?search=huggingface.co), then a site initial. The extension makes no network requests for icons.

To update an already loaded temporary copy, open `about:debugging#/runtime/this-firefox`, click **Reload** next to Linux Insight Tabs and refresh the dashboard.

## Browse by window

The **Firefox Tabs** filter under **Processes** groups web tabs as **Window 1**, **Window 2** and so on. Only windows with eligible web tabs are numbered. Sorting and searching preserve these labels. Closing a window or its last eligible tab renumbers the remaining groups. Firefox IDs stay internal. Select a window header or press Enter or Space to collapse or expand its rows. The count excludes private tabs, internal pages and the dashboard. Sorting applies within each window. Search opens matching groups and shows matching and total counts. Clearing search restores the previous collapsed groups until dashboard reload. **Overview** shows five read-only rows with separate CPU and memory columns. Select the heading to collapse the list or **View all** to expand it. Hover over a measurement to check its source. Reload the extension and the dashboard after an update.

## Desktop launcher

On X11 with Firefox as the default browser, open [Linux Insight](../README.md#open-from-the-desktop) and choose **Enable Firefox tabs** once. This enables desktop accessibility, which can expose interface contents to other local apps. The launcher remembers the choice in `~/.config/linux-insight/firefox` under the default configuration path. Choose **Skip** to leave accessibility unchanged. Remove the preference file to choose again. To turn accessibility off separately, if you do not need it for other tools, run `gsettings set org.gnome.desktop.interface toolkit-accessibility false`.

The launcher uses two Firefox windows, one for Linux Insight and one for Process Manager. It looks for existing pages before opening missing ones. Keep Process Manager unminimized with its tab selected. It can sit behind the dashboard. Minimizing it can freeze the table even when accessibility tools can still read the rows. When the extension detects a minimized manager, it pauses estimates and shows a notice. Restore the window with Process Manager selected. The dashboard checks window state about every two seconds while visible and requests fresh estimates on detecting restoration. If readings stay unavailable, clear the manager search and launch Linux Insight again to expand groups. Older duplicates and unrelated windows are left untouched. If dashboard activation fails, the launcher reports the problem without retrying in another window.

After restarting Firefox, launch Linux Insight again. You do not need to enable integration again. Suspend and resume preserve the add-on while Firefox stays running. The [session helper](session.py) loads the extension using an existing debugging page or a temporary tab in the Process Manager window. Let the file picker finish without switching focus. The helper closes its own setup tab if it can still identify it safely, then refreshes the dashboard after setup.

The launcher expands collapsed site groups in Process Manager. If new groups appear collapsed, expand them or launch Linux Insight again. Tabs marked **Unloaded** have no readings until you visit them again. The launcher reconnects its own API when the Firefox process changes. Stop any manually started API before launching if you want automatic estimates.

This workflow targets a single Firefox session in English on Linux X11, the GTK file picker, Zenity and system Python with PyGObject, AT-SPI and python3-xlib. Firefox may need a restart after enabling accessibility. If setup fails or the add-on was removed during the session, use the manual instructions below. No signed add-on or remote debugging server is required.

## Load a temporary copy

1. Start the [dashboard](../frontend/README.md) and open Firefox 140 or newer.
2. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select [manifest.json](manifest.json) in this directory.
3. Reload [Processes](http://127.0.0.1:4173/#processes?search=YouTube) in the same profile.
4. Check the title, window and tab number. Select **Close tab** and confirm or cancel. Unsaved work may be lost.

Firefox removes temporary extensions on restart. See [Mozilla's temporary installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/). No signed package is published.

## Show CPU and RAM

### Automatic estimates for one Firefox session

Firefox 162 on Linux can display its own estimates in `about:processes?groupby=tab`. Open the address in a separate window, clear any search and expand site groups. Keep that tab selected and the window unminimized. It can sit behind the dashboard. The [optional session bridge](../backend/README.md#firefox-tab-estimates) requires Firefox accessibility support and the browser's main PID at API startup.

Rows marked **Firefox estimate** use whole-machine CPU and rounded memory from Firefox. The extension requests updates about every four seconds while Processes is visible. It hides samples older than eight seconds. For loaded tabs with identical titles on the same site, **Per-tab range** shows the lowest and highest estimates in that group. Equal values appear once. Sorting uses the upper bound. Firefox can reorder its rows independently of the tab strip, so individual assignments are ambiguous. Unloaded tabs are excluded. Different sites sharing a title, inconsistent group sizes, collapsed groups, unrecognized formats and missing readings may show dashes. A manual process link overrides the estimate until unlinked. Process CPU uses one logical core as 100%. Avoid comparing or adding readings with different bases.

### Import process totals

In Firefox Process Manager (Shift + Esc), copy site labels including their PIDs, such as `https://example.org (1234)`. Choose **Import site PIDs** in Processes and paste one or more labels. Firefox may only let you select individual labels. The extension reads the submitted text locally without clipboard permissions. Import covers all listed web tabs even when search hides some rows. It preserves existing links and skips unloaded tabs, missing processes and multiple candidate PIDs.

Site matching uses the scheme and hostname, including subdomains. A matching site is a hint. Containers, frames and process changes can make the association incorrect. Check the PID in Firefox. **Shared PID** counts linked tabs across all windows, including filtered rows. Each row repeats the entire process total. For Firefox's own per-tab estimates, enter `about:processes?groupby=tab` in the address bar on builds with the tab view.

### Link one process manually

1. Open Firefox Process Manager with Shift + Esc or `about:processes`. Find the website and note its content PID.
2. In Linux Insight, select **Link PID** on the tab row and enter that number. The table shows live process CPU and resident RAM. Click the PID and submit an empty field to unlink.
3. Sort by website, PID, CPU or RAM. The values belong to the selected process, which can serve multiple tabs. A tab can also use more than one process. Do not sum tab rows.

The extension checks for a live user-owned Firefox content process, but cannot independently verify the site's assignment. Check the PID again after reloading a website. A detected URL change, process exit, PID reuse, tab discard or tab closure clears the link. Associations stay in dashboard memory and expire on dashboard reload. Stale and missing measurements are hidden. **Close tab** always uses the Firefox tab identity independently of the PID.

## Permissions and limits

Version 1.10 uses Firefox's [tabs permission](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs) for web tab URLs, titles and icons. Only loopback has host permission. The content script renders only on the two local dashboard origins. The extension searches tab titles and hostnames locally and sends no tab inventory to the backend. The dashboard can see whether there is a matching tab. A desktop search still sends the typed query to the local API. The extension checks the selected tab's ID, window, title and URL again immediately before requesting removal. Browser navigation and removal are separate operations. The optional bridge reads Firefox’s own table locally. Title matching uses a new random nonce per request. A trusted local viewer could test guesses against the returned hashes.

Run these checks from the repository root with Node 24.

```bash
/usr/bin/python3 -I firefox-tabs/tests/test_session.py
node --check firefox-tabs/estimates.js
node --check firefox-tabs/links.js
node --check firefox-tabs/sites.js
node --check firefox-tabs/windows.js
node --check firefox-tabs/panel.js
node --check firefox-tabs/background.js
node --test firefox-tabs/tests/*.mjs
```
