# Team Board design guide for the Flutter apps

The mobile and desktop apps should look like the web app, with a layout that suits the device. Use Material 3 widgets with the theme below. There is no Figma file.

- How to call the server: [API guide](api-guide.md)
- What the product does: [spec](superpowers/specs/2026-12-27-team-board-design.md)

| Keep the same as the web | Change on phones |
|---|---|
| Colours, fonts, corner sizes | One list fills most of the screen; swipe for the next |
| The words on buttons and messages | Bottom navigation bar instead of the top bar |
| Who can see which button | A card opens as a full screen, not a pop-up |
| Empty, loading and error messages | Hold a card to drag it, and always offer "Move to…" too |

## What to build now

| Now | Later, when the server supports it |
|---|---|
| Login, home, boards, lists, basic cards | Attachments, comments, checklists, due dates, assignees |
| | Notifications and live updates |

Users, teams, projects and invites are managed by admins on the web. The first version of the app doesn't need them.

## Colours

There is one light theme. Dark mode is not designed yet.

| Name | Hex | Use |
|---|---|---|
| background | `#E2ECE7` | Page behind everything |
| column | `#D3E1DA` | Quiet filled areas |
| card | `#FAFDFC` | Cards, panels, bars, inputs, text on dark colours |
| line | `#CDD9D3` | Thin dividers and card borders |
| lineStrong | `#758C83` | Borders of inputs and secondary buttons |
| ink | `#12382E` | Text and primary buttons |
| inkHover | `#214F42` | Primary button when hovered |
| muted | `#486158` | Hints and less important text |
| accent | `#F8A823` | Decoration only: logo, top edge of the login card, line under the current page |
| danger / dangerSoft | `#B32322` / `#FFEAE7` | Errors, and a list over its limit |
| success / successSoft | `#185B37` / `#D9F5E1` | Success messages |

- Never use `accent` for text or as the only sign of something. It is too light to read.
- On a coloured board page, use `ink` for text, not `muted`.
- Never show a state by colour alone. Add words, such as "Over the limit of 3".

### Board colours

The API sends the name. New boards are `green` by default.

| Name | Tile | Tile when pressed | Board page | List |
|---|---|---|---|---|
| `green` | `#215D3B` | `#1A4D30` | `#C2D4C9` | `#ECF3EF` |
| `blue` | `#1C5284` | `#16446E` | `#C1D3D8` | `#ECF2F5` |
| `teal` | `#0B5B62` | `#084B51` | `#C1D4D1` | `#ECF3F2` |
| `purple` | `#5A3F82` | `#4A346D` | `#CBCFD8` | `#F0F1F4` |
| `pink` | `#8E3665` | `#772C54` | `#D7CFD1` | `#F4F1F2` |
| `orange` | `#884C1E` | `#723F17` | `#D5D2C6` | `#F3F2EE` |
| `red` | `#90302E` | `#782725` | `#D8CEC8` | `#F5F1EE` |
| `grey` | `#474F4C` | `#3A413F` | `#C7D1CC` | `#EEF2F0` |

Text on a tile is `card`.

### Dart starting point

A starting point, not tested in a Flutter project. It uses the `google_fonts` package.

```dart
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

abstract final class AppColors {
  static const background = Color(0xFFE2ECE7);
  static const column = Color(0xFFD3E1DA);
  static const card = Color(0xFFFAFDFC);
  static const line = Color(0xFFCDD9D3);
  static const lineStrong = Color(0xFF758C83);
  static const ink = Color(0xFF12382E);
  static const inkHover = Color(0xFF214F42);
  static const muted = Color(0xFF486158);
  static const accent = Color(0xFFF8A823);
  static const danger = Color(0xFFB32322);
  static const dangerSoft = Color(0xFFFFEAE7);
  static const success = Color(0xFF185B37);
  static const successSoft = Color(0xFFD9F5E1);
}

typedef BoardTone = ({Color tile, Color pressed, Color page, Color list});

const boardTones = <String, BoardTone>{
  'green': (tile: Color(0xFF215D3B), pressed: Color(0xFF1A4D30), page: Color(0xFFC2D4C9), list: Color(0xFFECF3EF)),
  'blue': (tile: Color(0xFF1C5284), pressed: Color(0xFF16446E), page: Color(0xFFC1D3D8), list: Color(0xFFECF2F5)),
  'teal': (tile: Color(0xFF0B5B62), pressed: Color(0xFF084B51), page: Color(0xFFC1D4D1), list: Color(0xFFECF3F2)),
  'purple': (tile: Color(0xFF5A3F82), pressed: Color(0xFF4A346D), page: Color(0xFFCBCFD8), list: Color(0xFFF0F1F4)),
  'pink': (tile: Color(0xFF8E3665), pressed: Color(0xFF772C54), page: Color(0xFFD7CFD1), list: Color(0xFFF4F1F2)),
  'orange': (tile: Color(0xFF884C1E), pressed: Color(0xFF723F17), page: Color(0xFFD5D2C6), list: Color(0xFFF3F2EE)),
  'red': (tile: Color(0xFF90302E), pressed: Color(0xFF782725), page: Color(0xFFD8CEC8), list: Color(0xFFF5F1EE)),
  'grey': (tile: Color(0xFF474F4C), pressed: Color(0xFF3A413F), page: Color(0xFFC7D1CC), list: Color(0xFFEEF2F0)),
};

final appTheme = ThemeData(
  useMaterial3: true,
  scaffoldBackgroundColor: AppColors.background,
  colorScheme: ColorScheme.fromSeed(seedColor: AppColors.ink).copyWith(
    primary: AppColors.ink,
    onPrimary: AppColors.card,
    surface: AppColors.card,
    onSurface: AppColors.ink,
    onSurfaceVariant: AppColors.muted,
    outline: AppColors.lineStrong,
    outlineVariant: AppColors.line,
    error: AppColors.danger,
    onError: AppColors.card,
    errorContainer: AppColors.dangerSoft,
    onErrorContainer: AppColors.danger,
  ),
  textTheme: GoogleFonts.hankenGroteskTextTheme().apply(
    bodyColor: AppColors.ink,
    displayColor: AppColors.ink,
  ),
);

final pageHeading = GoogleFonts.bricolageGrotesque(
  fontSize: 24,
  fontWeight: FontWeight.w700,
  color: AppColors.ink,
);
```

## Fonts

Both are free on Google Fonts. Put the font files inside the app so that it also works without internet.

| Text | Font | Size | Weight |
|---|---|---|---|
| Page heading | Bricolage Grotesque | 24 | Bold |
| Section heading, board tile name | Bricolage Grotesque | 18 | Bold |
| List name | Bricolage Grotesque | 16 | Bold |
| Body, inputs, primary button | Hanken Grotesk | 16 | Normal (button: semibold) |
| Labels, secondary button | Hanken Grotesk | 14 | Semibold |
| Card title, hints | Hanken Grotesk | 14 | Normal |
| Errors | Hanken Grotesk | 14 | Medium |
| "Done list", "Over the limit of 3" | Hanken Grotesk | 12 | Normal |

These fonts have no Nepali (Devanagari) letters. Use Noto Sans Devanagari as the fallback. Respect the text size set on the person's phone, and let long names wrap.

## Sizes

| Item | Value |
|---|---|
| Smallest touch area | 48 × 48 on Android, 44 × 44 on iOS |
| Primary button | Height 44 or more, corners 8, `ink` with `card` text |
| Secondary button | `card` with a `lineStrong` border, corners 8 |
| Input | Height 44 or more, corners 8, label above it |
| Panel, list, board tile | Corners 12 |
| Card | Corners 8, `line` border, padding 12 × 8, gap of 8 between cards |
| Login card | Corners 16, at most 384 wide, 4 thick `accent` top edge |
| Page side padding | 16 on phones, 24 on wide screens |
| List width | 82% of the screen, at most 288 on wide screens; gap 12 |
| Board tile | At least 96 high |
| Disabled button | 60% opacity |

Keep movement short, about 0.2 to 0.35 seconds, and turn it off when the phone asks for reduced motion. The logo is three columns with the middle one in `accent`.

## Rules for every screen

- **Loading:** show grey shapes where the content will be. On a button, disable it until the server answers.
- **Error in a form:** show it next to the field, and keep what the person typed.
- **Refused change:** show the server's `error.message`, and keep it until the person dismisses it.
- **No internet:** say "You're offline. Check your connection and try again." and offer "Try again". The web has no such message yet.
- **Unknown error:** "Something went wrong. Try again."
- **Success:** a short message at the bottom for about 6 seconds, such as "Board Client websites created".
- **Not allowed:** hide the button. Don't show it greyed out.
- **Screen readers:** give every icon button a name, such as "Settings for To Do".

## Who sees what

Everyone can open and star every board.

| Action | Admin | Team lead | Member | Front desk |
|---|---|---|---|---|
| Create, edit, close or reopen a board | All | Own team | No | No |
| Add, edit, move or archive a list | All | Own team | No | No |
| Create a card | All | Own team | Own team | All |
| Edit or move a card | All | Own team | Own team | No |
| Archive or restore a card | All | Own team | No | No |

On a closed board, hide every change except starring, and reopening for those who can. The server checks all of this again.

## Screens

### Login

![Login](design-guide/login-phone.png)

- Heading "Log in to Team Board", then Email, Password, "Log in" and "Forgot password?".
- Wrong details: "Email or password is incorrect."
- Too many attempts: "Too many attempts. Wait a few minutes and try again."
- **Forgot password:** heading "Reset your password", Email, "Send reset link". Then always show "If that email has an account, we've sent a reset link. It expires in 1 hour."
- The links in invite and reset emails open the web page, where the person sets a password. They then log in to the app.
- There is no sign-up button. People join by invite only.

### Home

![Home](design-guide/home-phone.png)

- "Welcome, {name}", then the role and team.
- "Create board", for those who can.
- Boards in this order: Starred, Your team, Other teams, Closed boards. Leave out empty groups. For someone with no team, use "All teams".
- No boards: "No boards yet." with "Create one.", or "Your team lead or an admin can create one."
- **On phones:** pull down to refresh. The bottom bar has two items for now, Boards and Account (name, role, "Log out"). Notifications gets its place later.

### Create board

- Board name, Team (only if there is more than one choice), Colour, "Create board", "Cancel".
- Show the eight colours as 44 × 44 squares, with a mark on the chosen one and a spoken name for each.
- After saving, open the new board.
- **On phones:** use a full screen.

### Board

![Board on a phone](design-guide/board-phone.png)
![Board on a wide screen](design-guide/board-desktop.png)

- Board name, team, star and "Board settings". The page takes the board's colour.
- Each list shows its name and its number of cards. With a limit, show `2 / 3`.
- Over the limit: the number in `danger` on `dangerSoft`, and "Over the limit of 3".
- The list that counts as finished says "Done list". Use `isDone` from the API, never the name.
- Empty list: "No cards yet."
- Closed board: "This board is closed", and "Reopen board" for those who can.
- Board missing: "Board not found", "The link may be wrong or incomplete.", "See all boards".
- **On phones:** one list at a time, with the edge of the next one visible. Put star and settings in the top bar. Collapsing lists isn't needed.
- **On desktop:** follow the web layout, with lists side by side.

### Board settings

- Board name, Colour, "Save", "Cancel", "Close board".
- Beside "Close board": "Closing deletes nothing. The board can be read, but not changed, until it is reopened."

### List settings

![List settings](design-guide/list-settings-phone.png)

- List name and Card limit, with the hint "Shows a warning when the list has more cards. Empty means no limit."
- "Save", "Cancel", "Make this the Done list", "Archive list".
- The Done list can't be archived. Show "Cards in this list count as done. To archive it, make another list the Done list first."
- **On phones:** use a sheet from the bottom.
- "Add a list" stays open after saving, ready for the next name.

### Card

The web card screens aren't built yet. This is the plan, and screenshots will follow.

- "Add a card" at the bottom of a list. It stays open for the next title.
- The card screen has the title, client project, "Move to…" and "Archive".
- "Move to…" asks for the list, then the place in it.
- **Dragging:** hold the card until it lifts, with a small vibration. Near the screen edge, scroll to the next list. Move the card at once, and put it back with the reason if the server refuses.
- **Someone else changed it (409 with `details.card`):** show the newest card and say "Someone else changed this card. Check it and try again." Keep what the person typed.

## Before showing a version

- [ ] Works on a small phone (375 × 667) and with large system text
- [ ] Every screen has its loading, empty, error and offline state
- [ ] Tried once with each of the four roles
- [ ] Every drag can also be done with "Move to…"
- [ ] Tried with TalkBack or VoiceOver
- [ ] On desktop, everything works with the keyboard
