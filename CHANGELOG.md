# Changelog

All notable changes to this plugin. Versions follow [semantic versioning](https://semver.org).

## 1.5.3, 2026-12-30

- An open question on the reply's last line ("**Which send time should we use?**") gets buttons from lettered options right above it. One sentence may stand in between when one of the options is marked "(recommended)". Content lists further up, options that belong to an earlier question, quotes, tables, code and numbered lists still draw nothing.

## 1.5.2, 2026-12-28

- A bold question that goes on after its "?" ("**Send it tonight?** It goes to …"), or a bold label followed by the question, gets buttons when lettered options A and B stand right under it. Without options it is still a lead-in.
- Option lines with the letter inside the bold are read: "**A. Yes, send it (my pick):** …", "**A (recommended): Yes.** …", "**A (my pick):** Yes".
- Ticket ids with longer prefixes ("PROJECT-123") are carried with the answer.
- A long choice shows its first sentence when that fits ("Yes, merge the fix. The check then …" shows "Yes, merge the fix").

## 1.5.1, 2026-12-21

- A plain closing question ("Merge PR 12 into main?") gets buttons too. The app's own buttons for a closing question go away once the next reply comes in; these stay, so you can scroll up and answer one you missed.
- "No, keep it as is, or yes, add it?" splits into two buttons, not four.

## 1.5.0, 2026-12-21

- Questions in the shapes chats actually write now get their buttons:
  - an either/or ("Send it as is, or change it first?"), with one button per side, also a short list after a colon ("Which one: D2 or D1?");
  - choices marked in the question ("… now (A), or … (B)?");
  - choices or "(recommended: yes)" right after the "?" ("**Apply?** 1 yes, 2 no");
  - a bold question in a bullet;
  - a bold label on the reply's last line;
  - a plain last line that spells out its choices.
- Text after the "?" that is no list of choices is still a lead-in.
- A long choice drops its bracketed aside before it is cut ("Sidebar (my pick, …)" shows "Sidebar"), and a version code before a colon stays ("A1: the amount slides…").
- "(recommended: no)" makes No the main button.

## 1.4.1, 2026-12-11

- A question answered on its own line, like `**Do you get e-mails?** Yes, …`, draws no buttons. A line asks only when it ends with its "?".

## Renamed, 2026-12-11

The repository is now `markussmueller/claude-answer-buttons-mod`, so its name says it is a Claude mod. The plugin stays `answer-buttons` and the marketplace stays `claude-answer-buttons`, so existing installs keep working and updating; only the install address changed. GitHub redirects the old address.

## Moved, 2026-12-11

The repository moved from `fsmventures/fs-answer-buttons` to `markussmueller/claude-answer-buttons`, and the plugin is now `answer-buttons` (marketplace `claude-answer-buttons`). The code is 1.4.0 unchanged apart from the name. GitHub redirects the old address. To switch an existing install, see "Installed it as fs-answer-buttons?" in the README.

## 1.4.0, 2026-12-10

- Lists of open points and quoted drafts draw no buttons. Only questions do.

## 1.3.7, 2026-12-10

- A long choice's button shows its label, the text before the colon, instead of a sentence cut in half.

## 1.3.6, 2026-12-10

- The caption above an unnumbered question's row is the question alone, without its inline choices or "(recommended)".

## 1.3.5, 2026-12-09

- The ✕ on the reply bar stays at the top right in a narrow window.

## 1.3.4, 2026-12-09

- The hover Reply is a ↩ icon at the bottom right of a reply.

## 1.3.3, 2026-12-09

- The ↩ line above a sent reply is stored by the sent message's id, so two equal messages never show each other's quote.

## 1.3.2, 2026-12-09

- The ↩ line no longer squeezes the sent message.

## 1.3.1, 2026-12-09

- A sent reply shows what it replied to in a dim ↩ line above it again. The app itself shows the quote only for messages queued while Claude works.

## 1.3.0, 2026-12-09

- Desktop: point at a reply to get a Reply control.
- Options with blank lines between them all get buttons.
- No second Reply where the questions already have one.

## 1.2.0, 2026-12-09

- Desktop: right-click a reply to reply to all of it, like in a messenger.

## 1.1.0, 2026-12-09

- The plugin tells Claude how to write questions, so its questions get buttons.

## 1.0.0, 2026-12-09

- First release: Yes and No under yes-or-no questions, one button per option, and Reply.
