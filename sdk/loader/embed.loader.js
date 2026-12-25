// The public entry point served at https://cdn.zidl.io/embed.js.
//
// This file is a TEMPLATE: `npm run sdk:publish` substitutes __ZIDL_VERSION__
// with the version from sdk/package.json before uploading it. It is the only
// mutable object in the bucket (max-age=300); everything under /v/<version>/ is
// immutable, so a deploy can never pair a new embed.js with a stale embed.css.
// Rolling back is re-uploading this one file pinned to an older version.
//
// Deliberately dependency-free, unminified, and ES5 — it runs on the customer's
// page before anything of ours is loaded, and it must never be the thing that
// breaks their site.
(function () {
  // A page that includes the tag twice would otherwise mount two overlays.
  if (window.__ZIDL_LOADED__) return

  // Null inside modules, event handlers, and async callbacks. We need the
  // element to read the data-* attributes and to locate our own origin, so
  // there is nothing sensible to do without it.
  var me = document.currentScript
  if (!me) return

  // Mirrors the bundle's own gate, which is too late to save the bytes. Keep the
  // two in step: sdk/src/utils/config.ts, shouldActivate().
  if (!shouldLoad(me)) return

  window.__ZIDL_LOADED__ = 1

  // ".../embed.js" -> ".../v/1.0.0/". Strips any query string along with the
  // filename. The real bundle resolves embed.css and excalidraw.js relative to
  // its own src (see sdk/src/utils/scriptUrl.ts), so all three stay inside this
  // one immutable folder.
  var base = me.src.replace(/[^/]*$/, '') + 'v/__ZIDL_VERSION__/'

  // embed.css is fetch()ed by injectShadowStyles rather than <link>ed, so the
  // preload has to be as="fetch" with crossorigin to match the real request —
  // as="style" would warn and download it a second time. This overlaps the CSS
  // download with the bundle's, absorbing most of the extra hop this file adds.
  var pre = document.createElement('link')
  pre.rel = 'preload'
  pre.as = 'fetch'
  pre.crossOrigin = 'anonymous'
  pre.href = base + 'embed.css'
  document.head.appendChild(pre)

  var s = document.createElement('script')
  s.src = base + 'embed.js'

  // Forward the embed tag's configuration (data-hosts, data-zidl-key,
  // data-env, data-commit, data-force) onto the injected script — every
  // data-* attribute, so a new one needs no change here. A dynamically inserted
  // classic script still sets document.currentScript while it executes, so the
  // bundle's own parseConfig reads these exactly as if the customer had pointed
  // their tag straight at the versioned URL.
  for (var i = 0; i < me.attributes.length; i++) {
    var a = me.attributes[i]
    if (a.name.slice(0, 5) === 'data-') s.setAttribute(a.name, a.value)
  }

  ;(document.head || document.documentElement).appendChild(s)

  /** Lower-cased, without a port, surrounding space, or a trailing root dot. */
  function normalise(host) {
    return host.replace(/^\s+|\s+$/g, '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
  }

  // `*` matches anything; a leading `*.` matches subdomains only, so
  // `*.acme.com` covers staging.acme.com but not acme.com.
  function matches(pattern, host) {
    if (!pattern || !host) return false
    if (pattern === '*') return true
    if (pattern.slice(0, 2) === '*.') {
      var suffix = pattern.slice(1)
      return host.length > suffix.length && host.slice(-suffix.length) === suffix
    }
    return host === pattern
  }

  function media(query) {
    if (typeof window.matchMedia !== 'function') return false
    return window.matchMedia(query).matches === true
  }

  // A phone, but not a tablet or a touchscreen laptop. Both axes clear the floor
  // so a landscape phone (wide but short) still counts as one. Two Level 3
  // queries rather than one Level 4 `or`, which older browsers cannot parse.
  function isPhone() {
    return (
      media('(pointer: coarse) and (hover: none)') &&
      !media('(min-width: 600px) and (min-height: 600px)')
    )
  }

  function shouldLoad(script) {
    // data-force overrides everything, exactly as it does in the bundle.
    if (script.hasAttribute('data-force')) return true
    return !isPhone() && hostAllowed(script)
  }

  function hostAllowed(script) {
    var raw = script.getAttribute('data-hosts')
    if (raw == null) return true

    var parts = raw.split(',')
    var host = normalise(window.location.hostname || '')
    var listed = false
    for (var n = 0; n < parts.length; n++) {
      var pattern = normalise(parts[n])
      if (!pattern) continue
      listed = true
      if (matches(pattern, host)) return true
    }
    // An attribute that parses to nothing — a `%VITE_HOSTS%` the customer's
    // build left uninterpolated — is not a host list. parseConfig falls back to
    // the env rule there, so this must not be the thing that stops the load.
    return !listed
  }
})()
