# Stage OS with and without Mantiq

Which parts of Stage OS work on their own, and which need Mantiq.

Stage OS is two things in one desktop:
- **The desktop itself**, built on GNOME: the bar, the world, apps, windows, Now, search, settings. It needs nothing
  but this laptop.
- **One screen of Mantiq's Stage** (http://127.0.0.1:8796): the cards, decisions, answers and Memory. These come from
  Mantiq and need it running and licensed.

```mermaid
flowchart LR
  subgraph Alone["Works without Mantiq"]
    D["Desktop and bar"]
    A["Apps and windows"]
    N["Now: notifications, controls, calendar"]
    S["Search and everyday tools"]
    L["Look and settings"]
  end
  subgraph WithM["Needs Mantiq (the Stage, licensed)"]
    K["Ask Mantiq, voice, answers"]
    H["Stage home: cards, places, Memory"]
    De["Decisions, While you were away"]
    T["History, Mantiq's settings, the viewer"]
  end
  G["GNOME 50 on this laptop"] --> Alone
  M["Mantiq's Stage<br/>127.0.0.1:8796"] --> WithM
  Alone --- WithM
```

## Works without Mantiq

Everything here keeps working when Mantiq is stopped, not installed or not licensed.

| Area | Features |
| --- | --- |
| The desktop | Turning Stage OS on and off (off gives GNOME back exactly, at once); the one bar at the bottom (centred or edge to edge); the Stage mark; home is the world at login and when the last window closes |
| The bar | The search field (apps, files, settings); the app strip (pinned and running apps, icon size); the bell; the system monitor (CPU, RAM); privacy lights (mic, camera, location, screen sharing) with Stop; the clock, which opens Now |
| Apps and windows | Running apps; Applications (Overview and Launcher, For now, Most used, All A–Z, search, Pin, Move to a group, Remove… through App Center); each app in its own place in the world; numbered app order with drag to reorder; three-finger swipes between apps; magnetic tiling; snap layouts (Super+Z) and snap groups; named views ("save this as morning"); the window switcher (Alt+`); floating windows (like a Meet call) left floating; full-screen apps with Super and the corner back to the world; the device chip for USB drives; more than one display |
| The world | Zoom and camera flights; the app places; Tab through it with the keyboard; smooth or reduced motion |
| Now | All notifications; Wi-Fi, Bluetooth, power, Night Light, Dark Style, airplane mode, Do Not Disturb; volume and per-app volume; brightness; battery; the calendar (Day, Week, Month) with events; world clocks and weather; modes (Work, Meeting, Focus, Presenting, Travel, Night) with Undo; "Not usual"; focus modes with the held-back count |
| Search and tools | Search in the world (apps, windows, files, settings, actions), fuzzy from the first letter; calculator and units; the web row; clipboard history; emoji picker; the keys sheet; media controls |
| Look and settings | Stage OS's own Settings panel: places, look, bar and apps, touchpad, displays, add-ons; dark and light; accent colours; solid or transparent panels; the backgrounds (stars, plain, dots, graph paper, dusk, contours, horizon, your wallpaper, and the ten natural scenes) and their drift; Urdu (Nastaliq) in the shell |

## Needs Mantiq

These read from Mantiq's Stage, or send your own taps and words to it. Without Mantiq they are hidden or say so.

| Area | Features |
| --- | --- |
| Asking | Ask Mantiq from the bar (without Mantiq the field only searches); the microphone and voice; Mantiq's answer panel and "Keep on stage"; pictures to Mantiq (paste with Ctrl+V or attach the last screenshot); "Ask" on a card |
| Stage home | The places Mantiq fills: Needs you, In motion, Today, Found for you, Library, Projects; the cards with their tools (Details, Ask, the app it is about, × with Undo); dots for older cards; the line saying what Mantiq is doing |
| The bar | The raised hand with how many things need you |
| Decisions | Decisions in 3 steps (Read why, See the plan, Approve, Not now, I have a question); simple decisions (Approve or Install, Not now); Invoverse's options |
| While you were away | The card on Home and "Got it", shared with the Stage's page |
| The top row | The counts (needs you, in motion, done today); New conversation; History; Mantiq's panel |
| Settings › Mantiq | Mantiq's own sections in Stage OS Settings: AI engines, voice, mail and accounts, routines, cards, health, licence |
| Memory | The Memory map and its zones |
| The Stage's viewer | Documents, PDFs, images and galleries opened from cards; Now playing for videos Mantiq plays |

## When Mantiq is not there

```mermaid
flowchart TD
  Start["Stage OS starts"] --> Q{"Mantiq's Stage answers?"}
  Q -->|"yes, licensed"| On["Everything above"]
  Q -->|"not yet (first 30 s after login)"| Wait["'Not reached' line; nothing hidden"]
  Q -->|"stopped, licence known from the last day"| Away["'Not reached' line; Mantiq's cards go until it is back"]
  Q -->|"installed, no licence key"| Key["Mantiq's parts hidden; 'Enter licence key';<br/>Settings › Licence takes the key"]
  Q -->|"not installed, or away for over a day"| No["Mantiq's parts hidden; 'Install Mantiq' with a key;<br/>home is Running apps; the field only searches"]
  Q -->|"Mantiq newer than Stage OS"| New["Read only: 'update needed'; buttons say why"]
  No -->|"Mantiq comes back"| On
```

- Nothing in the desktop half waits for Mantiq or breaks without it.
- When Mantiq comes back, its parts return by themselves, and the world goes back to Stage home if that is where you
  were (build 43).

## Not built yet: would need Mantiq to act on the desktop

Planned, once it is decided what Mantiq may do on the desktop: Undo history, "say what you want" ("quieter and
dimmer"), suggested modes before meetings, sorting notifications (Act / Know), Pause Mantiq, Settings › Mantiq, and
"Ask Mantiq about this area".
