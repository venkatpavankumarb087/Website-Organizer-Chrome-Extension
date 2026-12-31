# Website Organizer (Browser Extension)

A customizable New Tab startpage and bookmark manager for your everyday websites — no login, no server, and your data stays under your control.

- **Website Version (no install needed):** https://website-organizer-one.vercel.app/
- **Extension Version (this repo):** Replaces `Ctrl + T` and the `+` New Tab button. *(Load it directly in your browser using the steps below.)*

---

## How to Install (Chrome, Edge, Brave)

1. Click **Code → Download ZIP** at the top of this page, then unzip the folder.
   *(Or clone it with `git clone https://github.com/venkatpavankumarb087/Website-Organizer-Chrome-Extension.git`)*
2. Open your browser's extensions page:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
3. Turn ON **Developer mode** (top-right).
4. Click **Load unpacked** and select the unzipped folder containing `manifest.json`.
5. Press `Ctrl + T` (or click `+`) and choose **Keep it** when prompted.

> **Back to default New Tab anytime:** Toggle **Website Organizer** OFF on your extensions page (or visit `chrome://new-tab-page`).

---

## Data Folder Sync (Keep Your Data Safe & Multi-User Ready)

Go to **`+` → Data Folder** to store your dashboard in a single `website-organizer-data.json` file on your computer using the File System Access API + IndexedDB. Your categories, Quick Access links, themes, accents, opacity, and fonts persist even if you remove and reinstall the extension.

- **Folder tip:** Chromium browsers block top-level folders like `Documents`, `Downloads`, or `Desktop`. Pick a dedicated subfolder instead (e.g., `Documents\WebsiteOrganizer`) and choose **Allow on every visit**.
- **Clean disconnect & reset:** Clicking **Disconnect** saves all pending changes to your folder, clears local browser storage, and resets open tabs back to the default starter layout — handy when switching users on the same PC.
- **No accidental merging:**
  - Connecting a **brand-new empty folder** from the untouched starter layout clears the defaults so you can build from a blank workspace (if you already edited the defaults, it asks before saving your edits).
  - Connecting an **existing folder** replaces browser data with that folder's saved preset instead of merging with the default layout.
- **Local-only data:** Recent search history stays inside the browser and is not written to `website-organizer-data.json`.
- **Browser note:** Data Folder Sync requires desktop Chromium browsers (Chrome, Edge, Brave). In other browsers (or to move data from the website version), use **`+` → Backup** and **`+` → Restore** (JSON).

---

## Features

- **Organized 4-Column Grid:** Responsive collapsible categories (`Click` to focus one, `Ctrl/⌘ + Click` to toggle multiple). Drag and drop both categories and links across categories in Edit mode.
- **Quick Access Bar:** Pin up to 5 favorite sites, reorder them in Edit mode, or launch them instantly with `Alt + 1–5`.
- **Smart Search Bar:**
  - Type normally to search the web using your browser's default search engine.
  - Type a domain or URL to open it directly.
  - Prefix with `#` (e.g., `#git`) to filter saved websites, with Google and Bing fallback buttons if no saved site matches.
  - Stores up to 20 recent searches locally (individually removable or clearable).
- **Paste URL Quick-Save:** Paste any `http://` or `https://` URL anywhere outside an input box to save it to an existing or new category in one click.
- **Link Details & History:** Right-click any saved link to add notes/descriptions and view daily clicks, total clicks, and the last 15 visit timestamps.
- **Smart Safeguards:** Duplicate URL warnings, multi-source favicon loading with initials fallback, and an **Undo** toast after deleting links or categories.
- **Appearance Customization:** Click the bottom-right pencil button for 10 solid colors, 10 curated wallpapers, custom image uploads, 6 accent color themes, per-category accent colors, a card glass opacity slider, 12 curated Google Fonts, custom Google Font imports, and separate fonts for website vs. category names.
- **Backup & Share:** Export/import JSON files (`+` → **Backup** / **Restore**) or generate/load share codes (`+` → **Preset Setup**).

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt + 1` to `5` | Open Quick Access slot 1–5 |
| `Ctrl/⌘ + F` | Focus search bar |
| `Ctrl/⌘ + A` | Expand or collapse all categories (outside inputs) |
| `Escape` | Close popup/panel, exit Edit mode, or clear search |

---

## Browser Compatibility

| Browser | Works as New Tab Extension? | Notes |
| --- | --- | --- |
| **Chrome / Edge / Brave** | Yes | Full support including Data Folder Sync |
| **Firefox** | Yes | Uses `browser.search.query`; use Backup/Restore (JSON) instead of Data Folder Sync. If signing/publishing, add the snippet below to `manifest.json` |
| **Opera** | No | Blocks `chrome_url_overrides` for New Tab — use the website link instead |
| **Safari** | No (without Xcode) | Use the website link instead |

Optional snippet for signing/publishing on **Firefox** only (do not add for Chrome):

```json
"browser_specific_settings": {
  "gecko": {
    "id": "website-organizer@example.com"
  }
}
```

---

## Moving Data Between Website & Extension

Browser storage is separate between the website version and the extension. Use **`+` → Backup** on the website to download a JSON file, then use **`+` → Restore** inside the extension to import it (or connect a Data Folder afterward).

---

## Author & Contact

**Venkat Pavan Kumar Basetty**
- Email: [venkatpavankumarb087@gmail.com](mailto:venkatpavankumarb087@gmail.com)
- LinkedIn: [linkedin.com/in/venkatpavankumarb087](https://www.linkedin.com/in/venkatpavankumarb087)