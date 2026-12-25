// Every stylesheet Zidl injects into the Excalidraw shadow tree, in one place.
// `HIDE_CHROME_CSS` is the composed sheet that `entry.tsx` adopts; the consts
// above it are its parts, kept separate so each rule set can be read against
// the reason it exists.

// Hide the footer's zoom controls (zoom is locked to 1 and driven by the host
// scroll, so they'd be non-functional/misleading) and the undo/redo buttons,
// and style the Zidl controls we inject into the toolbar. Pin bug stands out by
// colour, not by fill: a filled background is how Excalidraw says "this tool is
// selected", so a permanently filled bug button reads as one that is stuck on.
// The colour is Excalidraw's own primary, which is what its selected tools and
// hovers are already tinted with — and it follows the editor into dark mode.
// `color` here is load-bearing and easy to lose: these are all <button>s, and
// a button does not inherit colour — the UA stylesheet gives it `buttontext`, a
// SYSTEM colour resolved against the host DOCUMENT's colour scheme. On a page
// that declares `<meta name="color-scheme" content="dark">` that is white, so
// icons drawn with currentColor turned white against the light toolbar while
// looking perfectly correct on every light host. The shadow root does not
// isolate this — system colours are resolved from the document, not the tree.
// Every other control injected below names its own colour for the same reason.
// The radius is Excalidraw's own `--border-radius-lg`, not the Zidl token: these
// sit in a row with the native tools, and a rounder hover box on half of them
// reads as two different kinds of button.
const CUSTOM_TOOL_CSS =
  ".zidl-pin-tool,.zidl-eye-toggle,.zidl-group-trigger{" +
  "display:flex;align-items:center;justify-content:center;width:28px;height:28px;" +
  "padding:0;border:0;border-radius:var(--border-radius-lg,.5rem);" +
  "background:transparent;cursor:pointer;" +
  "color:var(--color-on-surface,#1b1b1f);" +
  "font-size:14px;line-height:1;align-self:center}" +
  ".zidl-eye-toggle:hover:not(:disabled),.zidl-group-trigger:hover{" +
  "background:var(--button-hover-bg,rgba(0,0,0,.06))}" +
  ".zidl-eye-toggle:disabled{opacity:.4;cursor:default}" +
  ".zidl-eye-toggle[aria-pressed=true],.zidl-group-trigger[aria-pressed=true]{" +
  "background:var(--color-primary-light,rgba(0,0,255,.1))}" +
  ".zidl-pin-tool{color:var(--color-primary,#6965db);transition:background .12s ease}" +
  ".zidl-pin-tool svg{stroke-width:2}" +
  ".zidl-pin-tool:hover:not(:disabled){background:var(--button-hover-bg,rgba(0,0,0,.06))}" +
  // No toggle state of its own: the overlay marks the toolbar `zidl-pinning`
  // while annotate mode is armed, and it then tints exactly like a selected
  // tool — same token, so "active" is one signal across the whole row.
  ".zidl-pinning .zidl-pin-tool{background:var(--color-primary-light,#e3e2fe)}" +
  ".zidl-pin-tool:disabled{color:var(--color-on-surface,#1b1b1f);opacity:.4;" +
  "cursor:default}" +
  // The Comment tool mirrors Pin bug; `zidl-commenting` moves the tint to it.
  ".zidl-comment-tool,.zidl-screenshot-tool{display:flex;align-items:center;justify-content:center;width:28px;height:28px;" +
  "padding:0;border:0;border-radius:var(--border-radius-lg,.5rem);background:transparent;cursor:pointer;" +
  "color:var(--color-primary,#6965db);line-height:1;align-self:center;transition:background .12s ease}" +
  ".zidl-comment-tool svg,.zidl-screenshot-tool svg{stroke-width:2}" +
  ".zidl-comment-tool:hover:not(:disabled),.zidl-screenshot-tool:hover:not(:disabled){background:var(--button-hover-bg,rgba(0,0,0,.06))}" +
  ".zidl-commenting .zidl-pin-tool{background:transparent}" +
  ".zidl-commenting .zidl-comment-tool{background:var(--color-primary-light,#e3e2fe)}" +
  ".zidl-comment-tool:disabled,.zidl-screenshot-tool:disabled{color:var(--color-on-surface,#1b1b1f);opacity:.4;cursor:default}";

// The tool line-up. Hand, eraser and image are dropped; the drawing tools are
// hidden behind the injected Draw strip — hidden rather than removed via
// `UIOptions.tools`, which would take their keyboard shortcuts with them.
// `data-testid` sits on the radio INPUT, so each label is matched through it.
// `.Stack_horizontal` is a grid, so `order` re-sequences the row (and the
// column, once docked) without moving a node — mode, tools, recorder, with an
// injected divider between each band.
const hideTool = (tool: string) =>
  `.excalidraw label.ToolIcon:has(input[data-testid="toolbar-${tool}"])`;

const HIDDEN_TOOLS = [
  "hand",
  "eraser",
  "image",
  "selection",
  "freedraw",
  "text",
  "rectangle",
  "diamond",
  "ellipse",
  "arrow",
  "line",
];

// A compact island: Excalidraw's own padding and gap are sized for 36px tools.
const TOOLSET_CSS =
  HIDDEN_TOOLS.map(hideTool).join(",") +
  "{display:none !important}" +
  ".excalidraw .App-toolbar__divider{display:none !important}" +
  ".excalidraw .App-toolbar{padding:3px !important}" +
  ".excalidraw .App-toolbar .Stack_horizontal{gap:2px !important}" +
  ".zidl-mode-toggle{order:0}" +
  ".zidl-divider--mode{order:1}" +
  ".zidl-pin-tool{order:2}" +
  ".zidl-comment-tool{order:2}" +
  ".zidl-screenshot-tool{order:2}" +
  '.zidl-tool-group[data-group="draw"]{order:3}' +
  ".zidl-eye-toggle{order:4}" +
  ".zidl-divider--rec{order:5}" +
  ".zidl-recorder-slot{order:6}";

// The Draw set: a trigger carrying the last-picked tool, and a strip of icon
// buttons below it — or beside it, stacked, once docked.
const TOOL_GROUP_CSS =
  ".zidl-tool-group{position:relative;display:flex;align-items:center;justify-content:center}" +
  ".zidl-group-trigger{position:relative}" +
  ".zidl-group-icon{display:flex;line-height:0}" +
  ".zidl-group-caret{position:absolute;right:0;bottom:0;display:flex;line-height:0;" +
  "opacity:.45;pointer-events:none;transition:transform .12s ease}" +
  ".zidl-group-caret svg{width:9px;height:9px}" +
  ".zidl-group-trigger[aria-expanded=true] .zidl-group-caret{transform:rotate(90deg)}" +
  ".zidl-toolbar-vertical .zidl-group-trigger[aria-expanded=true] .zidl-group-caret{transform:none}" +
  ".zidl-group-menu{position:absolute;z-index:10;top:calc(100% + 7px);left:-3px;" +
  "display:flex;flex-direction:row;gap:2px;padding:3px;" +
  "background:var(--island-bg-color,#fff);border-radius:var(--ds-radius-lg,8px);" +
  "box-shadow:var(--shadow-island,0 3px 10px rgba(0,0,0,.2));" +
  "animation:zidl-strip-x .12s ease-out}" +
  ".zidl-group-menu[hidden]{display:none}" +
  ".zidl-toolbar-vertical .zidl-group-menu{top:-3px;left:calc(100% + 7px);" +
  "flex-direction:column;animation-name:zidl-strip-y}" +
  "@keyframes zidl-strip-x{from{opacity:0;clip-path:inset(0 100% 0 0)}}" +
  "@keyframes zidl-strip-y{from{opacity:0;clip-path:inset(0 0 100% 0)}}" +
  "@media (prefers-reduced-motion:reduce){.zidl-group-menu{animation:none}}" +
  ".zidl-group-item{display:flex;align-items:center;justify-content:center;" +
  "width:28px;height:28px;padding:0;border:0;" +
  "border-radius:var(--border-radius-lg,.5rem);background:transparent;cursor:pointer;" +
  "color:var(--color-on-surface,#1b1b1f);line-height:0}" +
  ".zidl-group-item:hover{background:var(--button-hover-bg,rgba(0,0,0,.06))}" +
  ".zidl-group-item[aria-checked=true]{background:var(--color-primary-light,rgba(0,0,255,.1))}" +
  ".zidl-item-icon{display:flex;line-height:0}";

// The bands of the toolbar, and their divider, which turns once docked.
const BANDS_CSS =
  ".zidl-divider{width:1px;height:18px;align-self:center;margin:0 3px;" +
  "background:var(--default-border-color,rgba(0,0,0,.12))}" +
  ".zidl-toolbar-vertical .zidl-divider{width:18px;height:1px;margin:3px 0}" +
  // Draw/interact switch: a pill track holding both icons, the thumb under the
  // current mode. Stacks top-to-bottom once the toolbar is docked.
  ".zidl-mode-toggle{position:relative;display:flex;align-items:center;" +
  "align-self:center;width:52px;height:28px;padding:2px;border:0;" +
  "border-radius:999px;background:var(--button-hover-bg,rgba(0,0,0,.06));" +
  "color:var(--color-on-surface,#1b1b1f);line-height:0;cursor:pointer}" +
  ".zidl-mode-toggle:hover{background:var(--button-hover-bg-2,rgba(0,0,0,.1))}" +
  ".zidl-mode-toggle:focus-visible{outline:2px solid var(--color-primary,#6965db);outline-offset:1px}" +
  ".zidl-switch-thumb{position:absolute;top:2px;left:2px;width:24px;height:24px;" +
  "border-radius:999px;background:var(--island-bg-color,#fff);" +
  "box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .18s ease}" +
  ".zidl-switch-opt{position:relative;z-index:1;display:flex;align-items:center;" +
  "justify-content:center;width:24px;height:24px;opacity:.5;transition:opacity .15s,color .15s}" +
  ".zidl-switch-opt svg{width:14px;height:14px}" +
  '.zidl-mode-toggle[data-mode="interact"] .zidl-switch-thumb{transform:translateX(24px)}' +
  '.zidl-mode-toggle[data-mode="draw"] [data-opt="draw"],' +
  '.zidl-mode-toggle[data-mode="interact"] [data-opt="interact"]{opacity:1;color:var(--color-primary,#6965db)}' +
  ".zidl-toolbar-vertical .zidl-mode-toggle{flex-direction:column;width:28px;height:52px}" +
  '.zidl-toolbar-vertical .zidl-mode-toggle[data-mode="interact"] .zidl-switch-thumb{transform:translateY(24px)}' +
  "@media (prefers-reduced-motion:reduce){.zidl-switch-thumb,.zidl-switch-opt{transition:none}}" +
  ".zidl-recorder-slot{display:flex;align-items:center;align-self:center}";

// Docked-left layout: when the toolbar is dragged to the left edge it snaps
// there and stacks its tools vertically. left/top are set inline (dynamic);
// this class owns the orientation. The inner tools grid flips from a horizontal
// column-flow to a single vertical column.
const VERTICAL_TOOLBAR_CSS =
  ".zidl-toolbar-vertical{position:fixed !important;width:fit-content !important;" +
  "transform:none !important;display:flex !important;flex-direction:column !important;" +
  "align-items:center !important}" +
  ".zidl-toolbar-vertical .zidl-toolbar-grip{align-self:center;padding:6px 0}" +
  ".zidl-toolbar-vertical .Stack_horizontal{grid-auto-flow:row !important;" +
  "grid-template-columns:28px !important;grid-template-rows:none !important;" +
  "justify-items:center !important}";

// Interact mode: make everything in the overlay click-through so the host page
// is usable, except the toolbar (so you can switch back). The eye toggle hides
// just the drawing canvas. Excalidraw's selectable tools (each a `<label>` radio)
// are disabled while browsing — nothing on the canvas is drawable, so offering
// them is a lie, and the injected shape/line dropdowns and the eye go with them
// (`viewControls` disables the eye itself; this only stops the hover fill). The
// mode button and pin bug stay live: toggling back and marking a bug are the
// two things browsing is for.
// Each mode shows only its own tools. Draw: the drawing tools laid out inline
// (the Draw trigger goes, its strip stays open) plus the eye. Interact: Pin bug,
// Comment and the recorder. A running or paused recording keeps its strip in
// draw mode, or its only stop button would vanish with a mode switch.
const TB = ".excalidraw .App-toolbar";
const LIVE_REC = '[data-state="recording"],[data-state="paused"]';
const MODE_TOOLS_CSS =
  `${TB} .zidl-pin-tool,${TB} .zidl-comment-tool,${TB} .zidl-group-trigger,` +
  `${TB} .zidl-recorder-slot:not(:has(${LIVE_REC})),` +
  `${TB} .zidl-divider--rec:not(:has(+ .zidl-recorder-slot :is(${LIVE_REC})))` +
  "{display:none}" +
  `${TB} .zidl-group-menu,${TB} .zidl-group-menu[hidden]{position:static;display:flex;` +
  "padding:0;background:none;box-shadow:none;animation:none}" +
  `.zidl-interacting ${TB} .zidl-tool-group,.zidl-interacting ${TB} .zidl-eye-toggle{display:none}` +
  `.zidl-interacting ${TB} .zidl-pin-tool.zidl-pin-tool,.zidl-interacting ${TB} .zidl-comment-tool.zidl-comment-tool,` +
  `.zidl-interacting ${TB} .zidl-recorder-slot.zidl-recorder-slot{display:flex}` +
  `.zidl-interacting ${TB} .zidl-divider.zidl-divider--rec.zidl-divider--rec{display:block}`;

const MODE_CSS =
  ".zidl-interacting .excalidraw,.zidl-interacting .excalidraw__canvas," +
  ".zidl-interacting .Island{pointer-events:none !important}" +
  ".zidl-interacting .App-toolbar{pointer-events:auto !important}" +
  ".zidl-interacting .App-toolbar label,.zidl-interacting .zidl-tool-group{" +
  "pointer-events:none !important;opacity:.4 !important;cursor:default !important}" +
  ".zidl-hidden .excalidraw__canvas{visibility:hidden}" +
  MODE_TOOLS_CSS +
  // While Pin bug or Comment is armed the layer sits level with the capture
  // layer: the canvas lets clicks through to it, the toolbar keeps them.
  ".zidl-pinning .excalidraw,.zidl-pinning .excalidraw__canvas," +
  ".zidl-pinning .Island{pointer-events:none !important}" +
  ".zidl-pinning .App-toolbar{pointer-events:auto !important}" +
  // Excalidraw's narrow-window chrome (library button, undo/redo bar) steps
  // aside too, so nothing but the toolbar covers the host while picking.
  ".zidl-pinning .excalidraw .mobile-misc-tools-container," +
  ".zidl-pinning .excalidraw .App-bottom-bar," +
  ".zidl-pinning .excalidraw .App-bottom-bar *{visibility:hidden !important}";

// Header injected into the selected-shape properties panel (`.App-menu__left`):
// a drag grip, a title, and collapse/close buttons. `zidl-panel-collapsed` folds
// the panel to just this header by hiding its other children.
const PANEL_CSS =
  ".zidl-panel-header{display:flex;align-items:center;gap:2px;" +
  "padding:2px 2px 6px;user-select:none}" +
  ".zidl-panel-grip{cursor:grab;color:var(--color-on-surface,#868e96);" +
  "font-size:16px;line-height:1;padding:2px 4px;touch-action:none;user-select:none}" +
  ".zidl-panel-grip:active{cursor:grabbing}" +
  ".zidl-panel-title{flex:1;font-size:10px;font-weight:600;letter-spacing:.05em;" +
  "text-transform:uppercase;color:var(--color-on-surface,#868e96);opacity:.7}" +
  ".zidl-panel-btn{display:flex;align-items:center;justify-content:center;" +
  "width:24px;height:24px;padding:0;border:0;border-radius:var(--ds-radius);" +
  "background:transparent;color:var(--color-on-surface,#868e96);cursor:pointer}" +
  ".zidl-panel-btn:hover{background:var(--button-hover-bg,rgba(0,0,0,.06))}" +
  ".zidl-panel-collapsed>*:not(.zidl-panel-header){display:none !important}";

// The properties panel's "Layers" section (send to back / backward / forward /
// to front). Excalidraw gives the fieldset no class of its own, so it is matched
// by the only thing unique to it: the `.zIndexButton`s it holds. Annotations are
// scratch marks on a screenshot, not a composition — ordering them is chrome
// nobody reaches for, and the panel is shorter without it.
const HIDE_LAYERS_CSS =
  ".excalidraw .App-menu__left fieldset:has(.zIndexButton){display:none !important}";

// Strip the chrome we don't want: footer zoom controls (zoom is locked to 1 and
// driven by host scroll) and undo/redo; the top-left main menu (hamburger); the
// toolbar's "More tools" dropdown; the top-right Library trigger; the
// "keep tool active" lock toggle; the hint text below the toolbar; the
// bottom-right Help button, whose dialog documents Excalidraw's own shortcuts
// rather than Zidl's; and the "Scroll back to content" button, which offers to
// scroll the canvas independently of the host page it's pinned to.
// Excalidraw centres the toolbar across the viewport, parking its right end (and
// the recorder strip docked there) under the open panel. The overlay sets the
// inset; the cap keeps a narrow window from squeezing the toolbar row to nothing.
const PANEL_CLEARANCE_CSS =
  ".excalidraw .App-menu_top{padding-right:min(var(--zidl-panel-inset,0px),max(0px,calc(100% - 640px)))}";

export const HIDE_CHROME_CSS =
  ".excalidraw .zoom-actions,.excalidraw .undo-redo-buttons," +
  ".excalidraw .main-menu-trigger,.excalidraw .App-toolbar__extra-tools-trigger," +
  ".excalidraw .layer-ui__wrapper__top-right,.excalidraw .ToolIcon__lock," +
  ".excalidraw .help-icon,.excalidraw .scroll-back-to-content," +
  ".excalidraw .HintViewer{display:none !important}" +
  HIDE_LAYERS_CSS +
  ".zidl-toolbar-grip{display:flex;align-items:center;align-self:stretch;" +
  "padding:0 4px;cursor:grab;color:var(--color-on-surface,#868e96);font-size:13px;" +
  "line-height:1;user-select:none;touch-action:none}" +
  ".zidl-toolbar-grip:active{cursor:grabbing}" +
  CUSTOM_TOOL_CSS +
  TOOLSET_CSS +
  TOOL_GROUP_CSS +
  BANDS_CSS +
  VERTICAL_TOOLBAR_CSS +
  MODE_CSS +
  PANEL_CSS +
  PANEL_CLEARANCE_CSS;
