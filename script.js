// ----------------------- vimeo lightbox script ----------------------- //

function initVimeoLightboxAdvanced() {
  // Single lightbox container
  const lightbox = document.querySelector("[data-vimeo-lightbox-init]");
  if (!lightbox || lightbox.__terVimeoLightboxBound) return;
  lightbox.__terVimeoLightboxBound = true;

  // Open & close buttons
  const openButtons = document.querySelectorAll(
    '[data-vimeo-lightbox-control="open"]',
  );
  const closeButtons = document.querySelectorAll(
    '[data-vimeo-lightbox-control="close"]',
  );

  // Core elements inside lightbox
  let iframe = lightbox.querySelector("iframe"); // ← now let
  const placeholder = lightbox.querySelector(".vimeo-lightbox__placeholder");
  const calcEl = lightbox.querySelector(".vimeo-lightbox__calc");
  const wrapEl = lightbox.querySelector(".vimeo-lightbox__calc-wrap");
  const playerContainer = lightbox.querySelector(
    "[data-vimeo-lightbox-player]",
  );

  // State
  let player = null;
  let currentVideoID = null;
  let lightboxOpenID = 0;
  let videoAspectRatio = null;
  let globalMuted = lightbox.getAttribute("data-vimeo-muted") === "true";
  const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
  const playedOnce = new Set(); // track first play on touch
  const mobileQuery = window.matchMedia("(max-width: 767px)");
  const tabletQuery = window.matchMedia("(max-width: 991px)");
  let playbackOperationID = 0;
  let playbackPending = false;
  let desiredPlaying = false;

  // Fullscreen stays bound once when the lightbox switches between videos.
  const fsBtn = lightbox.querySelector('[data-vimeo-control="fullscreen"]');
  let fullscreenMode = null; // "native", "sdk" or "viewport"
  let fullscreenWanted = false;
  let fullscreenPending = false;
  let fullscreenOperationID = 0;

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement;
  }

  function isLightboxFullscreen() {
    return fullscreenMode !== null || fullscreenElement() === lightbox;
  }

  function syncFullscreenState() {
    const active = isLightboxFullscreen();
    const layout = fullscreenMode === "native" ||
      fullscreenMode === "viewport" || fullscreenElement() === lightbox;
    lightbox.setAttribute("data-vimeo-fullscreen", String(active));
    // Native iPhone video fullscreen must not resize its containing iframe.
    lightbox.setAttribute("data-vimeo-fullscreen-layout", String(layout));
    lightbox.setAttribute("data-vimeo-fullscreen-fallback",
      String(fullscreenMode === "viewport"));
    document.documentElement.classList.toggle(
      "is--vimeo-viewport-fullscreen", layout,
    );
    if (fsBtn) {
      fsBtn.setAttribute("aria-pressed", String(active));
      fsBtn.setAttribute("aria-label", active ? "Exit fullscreen" : "Enter fullscreen");
      fsBtn.setAttribute("title", active ? "Exit fullscreen" : "Enter fullscreen");
    }
  }

  function prepareFullscreenIframe(frame) {
    if (!frame) return;
    frame.setAttribute("allowfullscreen", "");
    const permissions = (frame.getAttribute("allow") || "")
      .split(";").map((value) => value.trim()).filter(Boolean);
    if (!permissions.some((value) => /^fullscreen(?:\s|$)/.test(value))) {
      permissions.push("fullscreen");
      frame.setAttribute("allow", permissions.join("; "));
    }
  }

  function waitForFullscreen(operation) {
    let timer;
    return Promise.race([
      Promise.resolve(operation),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Fullscreen timeout")), 1800);
      }),
    ]).finally(() => clearTimeout(timer));
  }

  async function exitLightboxFullscreen() {
    fullscreenOperationID += 1;
    fullscreenPending = false;
    fullscreenWanted = false;
    const previousMode = fullscreenMode;
    fullscreenMode = null;
    syncFullscreenState();

    try {
      if (fullscreenElement() === lightbox) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) await exit.call(document);
      } else if (previousMode === "sdk" && player) {
        await player.exitFullscreen();
      }
    } catch (error) {
      if (lightbox.getAttribute("data-vimeo-activated") !== "false" &&
          (fullscreenElement() === lightbox || previousMode === "sdk")) {
        fullscreenWanted = true;
        fullscreenMode = fullscreenElement() === lightbox ? "native" : "sdk";
      }
      throw error;
    } finally {
      syncFullscreenState();
    }
    if (player && lightbox.getAttribute("data-vimeo-activated") === "true") {
      runSizing().catch((error) => console.warn("Vimeo sizing failed:", error));
    }
  }

  async function enterLightboxFullscreen(ticket, { allowSDK = true } = {}) {
    const currentPlayer = player;
    const request = document.fullscreenEnabled && lightbox.requestFullscreen
      ? lightbox.requestFullscreen
      : document.webkitFullscreenEnabled ? lightbox.webkitRequestFullscreen : null;
    const useNative = typeof request === "function";
    fullscreenWanted = true;
    fullscreenMode = useNative ? "native" : "viewport";
    syncFullscreenState();

    // A thumbnail can enter fullscreen before the Vimeo player is ready.
    // Native element fullscreen preserves the click; other browsers use the viewport.
    if (!useNative && (!allowSDK || !currentPlayer)) return;

    try {
      // Include the close button and toolbar in native fullscreen.
      // Call immediately inside the click to preserve user activation.
      const operation = useNative
        ? request.call(lightbox)
        : currentPlayer.requestFullscreen();

      // A request may finish after the user closes the lightbox.
      Promise.resolve(operation).then(() => {
        if (fullscreenWanted) return;
        if (fullscreenElement() === lightbox) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) return exit.call(document);
        } else if (!useNative) return currentPlayer.exitFullscreen();
      }).catch(() => {});

      await waitForFullscreen(operation);
      if (ticket !== fullscreenOperationID || !fullscreenWanted) return;
      if (lightbox.getAttribute("data-vimeo-activated") === "false") {
        await exitLightboxFullscreen();
      } else if (!useNative) {
        fullscreenMode = "sdk";
      }
    } catch (_) {
      if (ticket === fullscreenOperationID && fullscreenWanted &&
          lightbox.getAttribute("data-vimeo-activated") === "true") {
        // Fill the browser viewport if native fullscreen is unavailable.
        fullscreenMode = fullscreenElement() === lightbox ? "native" : "viewport";
      }
    } finally {
      syncFullscreenState();
    }
  }

  prepareFullscreenIframe(iframe);
  syncFullscreenState();

  if (fsBtn) {
    fsBtn.style.removeProperty("display");
    if (fsBtn.tagName !== "BUTTON") {
      fsBtn.setAttribute("role", "button");
      fsBtn.setAttribute("tabindex", "0");
      fsBtn.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          fsBtn.click();
        }
      });
    } else {
      fsBtn.setAttribute("type", "button");
    }

    fsBtn.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (fullscreenPending) return;

      if (isLightboxFullscreen()) {
        exitLightboxFullscreen().catch((error) =>
          console.warn("Vimeo fullscreen could not be changed:", error));
        return;
      }
      if (!player || lightbox.getAttribute("data-vimeo-activated") !== "true") return;
      const ticket = ++fullscreenOperationID;
      fullscreenPending = true;
      try {
        await enterLightboxFullscreen(ticket);
      } finally {
        if (ticket === fullscreenOperationID) fullscreenPending = false;
        syncFullscreenState();
      }
    });
  }

  ["fullscreenchange", "webkitfullscreenchange"].forEach((eventName) => {
    document.addEventListener(eventName, () => {
      if (fullscreenElement() === lightbox) {
        if (fullscreenWanted) {
          fullscreenMode = "native";
        } else {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) Promise.resolve(exit.call(document)).catch(() => {});
        }
      } else if (fullscreenMode === "native" && !fullscreenPending) {
        fullscreenWanted = false;
        fullscreenMode = null;
      }
      syncFullscreenState();
    });
  });


  // Format time (seconds → "m:ss")
  function formatTime(s) {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60)
      .toString()
      .padStart(2, "0");
    return `${m}:${sec}`;
  }

  function clearWrapClamp() {
    wrapEl.style.maxWidth = "";
    wrapEl.style.width = "";
    wrapEl.style.height = "";
    if (iframe) {
      iframe.style.width = "";
      iframe.style.height = "";
    }
  }

  // Clamp wrap height — keep the video aspect (contain), never crop/cover.
  function clampWrapSize(ar) {
    const w = calcEl.offsetWidth || window.innerWidth;
    const h = calcEl.offsetHeight || window.innerHeight;
    if (!w || !h || !ar) return;
    wrapEl.style.maxWidth = Math.min(w, h / ar) + "px";
    wrapEl.style.width = "";
    wrapEl.style.height = "";
    if (iframe) {
      iframe.style.width = "";
      iframe.style.height = "";
    }
  }

  // Adjust sizing in "cover" mode (desktop attribute only — not used for mobile open)
  function adjustCoverSizing() {
    if (!videoAspectRatio) return;
    const cH = playerContainer.offsetHeight;
    const cW = playerContainer.offsetWidth;
    if (!cH || !cW) return;
    const r = cH / cW;
    const wEl = lightbox.querySelector(".vimeo-lightbox__iframe");
    if (!wEl) return;
    if (r > videoAspectRatio) {
      wEl.style.width = (r / videoAspectRatio) * 100 + "%";
      wEl.style.height = "100%";
    } else {
      wEl.style.height = (videoAspectRatio / r) * 100 + "%";
      wEl.style.width = "100%";
    }
  }

  // Hide and stop playback immediately, independently of fullscreen exit.
  async function closeLightbox() {
    lightboxOpenID += 1;
    lightbox.setAttribute("data-vimeo-activated", "false");
    lightbox.setAttribute("data-vimeo-sized", "false");
    lightbox.setAttribute("data-vimeo-loaded", "false");
    lightbox.setAttribute("data-vimeo-native-controls", "false");
    lightbox.removeAttribute("data-vimeo-mobile-fullpage");
    clearWrapClamp();
    requestVideoPause();
    try { await exitLightboxFullscreen(); }
    catch (error) { console.warn("Vimeo fullscreen could not be closed:", error); }
  }

  // Wire Escape key & close buttons
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (isLightboxFullscreen()) {
      exitLightboxFullscreen().catch((error) =>
        console.warn("Vimeo fullscreen could not be closed:", error),
      );
    } else {
      closeLightbox();
    }
  });
  closeButtons.forEach((btn) => btn.addEventListener("click", closeLightbox));

  // Ignore events from a replaced player and commands that have been superseded.
  function setupPlayerEvents() {
    const eventPlayer = player;
    eventPlayer.on("play", () => {
      if (player !== eventPlayer) return;
      if (lightbox.getAttribute("data-vimeo-activated") === "false") {
        Promise.resolve(eventPlayer.pause()).catch(() => {});
        return;
      }
      if (!desiredPlaying &&
          lightbox.getAttribute("data-vimeo-native-controls") !== "true" &&
          fullscreenMode !== "sdk") {
        Promise.resolve(eventPlayer.pause()).catch(() => {});
        return;
      }
      if (playbackPending && !desiredPlaying) return;
      desiredPlaying = true;
      lightbox.setAttribute("data-vimeo-loaded", "true");
      lightbox.setAttribute("data-vimeo-playing", "true");
      playedOnce.add(currentVideoID);
    });
    eventPlayer.on("pause", () => {
      if (player !== eventPlayer || (playbackPending && desiredPlaying)) return;
      desiredPlaying = false;
      lightbox.setAttribute("data-vimeo-playing", "false");
    });
    eventPlayer.on("ended", () => {
      if (player === eventPlayer) closeLightbox();
    });
    eventPlayer.getDuration().then((duration) => {
      if (player !== eventPlayer) return;
      if (durationLabel) durationLabel.textContent = formatTime(duration);
      lightbox.querySelectorAll('[data-vimeo-control="timeline"], progress')
        .forEach((element) => { element.max = duration; });
    }).catch((error) => console.warn("Vimeo duration unavailable:", error));
    eventPlayer.on("timeupdate", (data) => {
      if (player !== eventPlayer) return;
      if (timelineControl) timelineControl.value = data.seconds;
      if (timelineProgress) timelineProgress.value = data.seconds;
      if (durationLabel) durationLabel.textContent = formatTime(Math.trunc(data.seconds));
    });
    eventPlayer.on("fullscreenchange", ({ fullscreen }) => {
      if (player !== eventPlayer) return;
      if (fullscreen && fullscreenWanted && fullscreenMode !== "native") {
        fullscreenMode = "sdk";
      } else if (!fullscreen && fullscreenMode === "sdk") {
        fullscreenWanted = false;
        fullscreenMode = null;
      }
      syncFullscreenState();
    });
  }


  // Run sizing logic
  async function runSizing() {
    const mode = lightbox.getAttribute("data-vimeo-update-size");
    const target = player;
    const openTicket = lightboxOpenID;
    if (!target) return;
    const [w, h] = await Promise.all([target.getVideoWidth(), target.getVideoHeight()]);
    if (target !== player || openTicket !== lightboxOpenID ||
        lightbox.getAttribute("data-vimeo-activated") === "false" || !w || !h) return;
    const ar = h / w;
    const bef = lightbox.querySelector(".vimeo-lightbox__before");

    // Fullscreen / viewport shell: keep the real aspect ratio (contain), do not cover-crop.
    if (lightbox.getAttribute("data-vimeo-fullscreen-layout") === "true") {
      videoAspectRatio = ar;
      if (bef) bef.style.paddingTop = ar * 100 + "%";
      clampWrapSize(ar);
      return;
    }

    if (mode === "true") {
      if (bef) bef.style.paddingTop = ar * 100 + "%";
      clampWrapSize(ar);
    } else if (mode === "cover") {
      videoAspectRatio = ar;
      if (bef) bef.style.paddingTop = "0%";
      adjustCoverSizing();
    } else {
      clampWrapSize(ar);
    }
  }

  // Re-run sizing on viewport resize
  window.addEventListener("resize", () => {
    if (player && lightbox.getAttribute("data-vimeo-activated") !== "false") {
      runSizing().catch((error) => console.warn("Vimeo sizing failed:", error));
    }
  });

  function buildVimeoSrc(id, { nativeControls = false } = {}) {
    return `https://player.vimeo.com/video/${id}?api=1&background=${nativeControls ? 0 : 1}&controls=${nativeControls ? 1 : 0}&autoplay=0&loop=0&muted=${globalMuted ? 1 : 0}&playsinline=1`;
  }

  function replaceLightboxIframe() {
    const oldIframe = iframe;
    const newIframe = document.createElement("iframe");
    newIframe.className = oldIframe.className;
    newIframe.setAttribute("allow", oldIframe.getAttribute("allow") || "autoplay; encrypted-media; fullscreen");
    newIframe.setAttribute("frameborder", "0");
    prepareFullscreenIframe(newIframe);
    oldIframe.parentNode.replaceChild(newIframe, oldIframe);
    iframe = newIframe;
    player = null;
  }

  // Size the box from the poster immediately so it does not jump when Vimeo metadata arrives.
  function applyPosterAspect(imgEl) {
    if (!imgEl || lightbox.getAttribute("data-vimeo-update-size") !== "true") return;
    const w = Number(imgEl.getAttribute("width")) || imgEl.naturalWidth || 0;
    const h = Number(imgEl.getAttribute("height")) || imgEl.naturalHeight || 0;
    if (!w || !h) return;
    const ar = h / w;
    const bef = lightbox.querySelector(".vimeo-lightbox__before");
    if (bef) bef.style.paddingTop = ar * 100 + "%";
    clampWrapSize(ar);
  }

  // Open or switch video
  async function openLightbox(id, placeholderBtn, { autoplay = true } = {}) {
    const openTicket = ++lightboxOpenID;
    playbackOperationID += 1;
    desiredPlaying = false;
    playbackPending = false;
    lightbox.setAttribute("data-vimeo-playing", "false");
    // Custom chrome only — native Vimeo controls are a play-failure fallback.
    lightbox.setAttribute("data-vimeo-native-controls", "false");
    // Enter loading state immediately (bg + spinner; poster stays hidden until sized).
    lightbox.setAttribute("data-vimeo-activated", "loading");
    lightbox.setAttribute("data-vimeo-loaded", "false");
    lightbox.setAttribute("data-vimeo-sized", "false");

    // Update placeholder image attributes
    if (placeholderBtn) {
      ["src", "srcset", "sizes", "alt", "width", "height"].forEach((attr) => {
        const val = placeholderBtn.getAttribute(attr);
        if (val != null) placeholder.setAttribute(attr, val);
      });
      applyPosterAspect(placeholderBtn);
    }

    // — FULL RESET if new video ID —
    if (player && id !== currentVideoID) {
      await exitLightboxFullscreen();
      await player.pause();
      await player.unload();

      if (openTicket !== lightboxOpenID) return;

      replaceLightboxIframe();
      currentVideoID = null;
      lightbox.setAttribute("data-vimeo-playing", "false");
    }

    // Build a brand-new player if needed (custom UI only — avoids double chrome on mobile).
    if (!player) {
      iframe.src = buildVimeoSrc(id, { nativeControls: false });
      player = new Vimeo.Player(iframe);
      setupPlayerEvents();
      currentVideoID = id;
    }

    // Wait for real video aspect before revealing the player, so the poster is not the wrong size.
    try {
      await runSizing();
    } catch (error) {
      console.warn("Vimeo sizing failed:", error);
    }
    if (openTicket !== lightboxOpenID) return;
    lightbox.setAttribute("data-vimeo-sized", "true");

    // Now sizing is ready — show lightbox
    lightbox.setAttribute("data-vimeo-activated", "true");

    if (!autoplay) {
      requestVideoPause();
      return;
    }
    // Same path on mobile and desktop: one custom player, playsinline autoplay.
    requestVideoPlay();
  }

  // Keep user actions synchronous: never wait for volume or a timer before Play.
  function applyPlayerMute(target) {
    try {
      const operation = typeof target.setMuted === "function"
        ? target.setMuted(globalMuted)
        : target.setVolume(globalMuted ? 0 : 1);
      Promise.resolve(operation).catch(() => {});
    } catch (_) { /* Some devices manage volume at system level. */ }
  }

  function enableNativeMobileControls(target, error) {
    if (target !== player || (!isTouch && !mobileQuery.matches) ||
        lightbox.getAttribute("data-vimeo-activated") === "false") return;
    if (error?.name === "PasswordError" || error?.name === "PrivacyError") return;
    if (lightbox.getAttribute("data-vimeo-native-controls") === "true") return;

    const id = currentVideoID;
    if (!id) return;

    // Hide custom chrome and hand control to a single Vimeo player with native UI.
    lightbox.setAttribute("data-vimeo-native-controls", "true");
    replaceLightboxIframe();
    iframe.src = buildVimeoSrc(id, { nativeControls: true });
    player = new Vimeo.Player(iframe);
    setupPlayerEvents();
    currentVideoID = id;
    runSizing().catch((sizingError) =>
      console.warn("Vimeo sizing failed:", sizingError));
  }

  function requestVideoPlay() {
    if (!player || lightbox.getAttribute("data-vimeo-activated") === "false") return;
    if (playbackPending && desiredPlaying) return;
    const target = player;
    const ticket = ++playbackOperationID;
    desiredPlaying = true;
    playbackPending = true;
    let operation;
    try {
      // This call must remain in the original click/keyboard handler.
      operation = target.play();
    } catch (error) {
      operation = Promise.reject(error);
    }
    applyPlayerMute(target);
    Promise.resolve(operation).then(() => {
      if (target !== player || ticket !== playbackOperationID ||
          lightbox.getAttribute("data-vimeo-activated") === "false") {
        if (target !== player || !desiredPlaying) {
          Promise.resolve(target.pause()).catch(() => {});
        }
        return;
      }
      playbackPending = false;
      lightbox.setAttribute("data-vimeo-playing", "true");
      lightbox.setAttribute("data-vimeo-loaded", "true");
      playedOnce.add(currentVideoID);
    }).catch((error) => {
      if (target !== player || ticket !== playbackOperationID) return;
      playbackPending = false;
      desiredPlaying = false;
      lightbox.setAttribute("data-vimeo-playing", "false");
      enableNativeMobileControls(target, error);
      console.warn("Vimeo playback could not start:", error);
    });
  }

  function requestVideoPause() {
    desiredPlaying = false;
    lightbox.setAttribute("data-vimeo-playing", "false");
    const ticket = ++playbackOperationID;
    const target = player;
    if (!target) { playbackPending = false; return; }
    playbackPending = true;
    let operation;
    try { operation = target.pause(); }
    catch (error) { operation = Promise.reject(error); }
    Promise.resolve(operation).then(() => {
      if (target === player && ticket === playbackOperationID) playbackPending = false;
    }).catch((error) => {
      if (target !== player || ticket !== playbackOperationID) return;
      playbackPending = false;
      enableNativeMobileControls(target, error);
      console.warn("Vimeo playback could not pause:", error);
    });
  }

  function bindPlayerControl(element, label, action) {
    if (!element) return;
    if (element.tagName === "BUTTON") element.type = "button";
    else {
      element.setAttribute("role", "button");
      element.setAttribute("tabindex", "0");
      element.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        action();
      });
    }
    element.setAttribute("aria-label", label);
    element.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      action();
    });
  }

  // Bind DOM controls once; changing videos only replaces SDK event listeners.
  bindPlayerControl(lightbox.querySelector('[data-vimeo-control="play"]'),
    "Play video", requestVideoPlay);
  bindPlayerControl(lightbox.querySelector('[data-vimeo-control="pause"]'),
    "Pause video", requestVideoPause);
  bindPlayerControl(lightbox.querySelector('[data-vimeo-control="mute"]'),
    "Toggle sound", () => {
      if (!player || lightbox.getAttribute("data-vimeo-activated") === "false") return;
      globalMuted = !globalMuted;
      lightbox.setAttribute("data-vimeo-muted", String(globalMuted));
      applyPlayerMute(player);
    });

  const timelineControl = lightbox.querySelector('[data-vimeo-control="timeline"]');
  const timelineProgress = lightbox.querySelector("progress");
  const durationLabel = lightbox.querySelector("[data-vimeo-duration]");
  if (timelineControl) {
    ["input", "change"].forEach((name) => {
      timelineControl.addEventListener(name, (event) => {
        if (!player || lightbox.getAttribute("data-vimeo-activated") === "false") return;
        const target = player;
        const value = Number(event.target.value);
        if (timelineProgress) timelineProgress.value = value;
        target.setCurrentTime(value).catch((error) =>
          console.warn("Vimeo seeking failed:", error));
      });
    });
  }
  let hoverTimer;
  playerContainer.addEventListener("mousemove", () => {
    lightbox.setAttribute("data-vimeo-hover", "true");
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => lightbox.setAttribute("data-vimeo-hover", "false"), 3000);
  });


  // Visible fullscreen host for the native Vimeo player (mobile/tablet only).
  // A 1px/opacity-0 iframe is blocked by iOS — the host must be on-screen.
  let nativeHost = null;
  let nativeIframe = null;
  let nativeCloseBtn = null;
  let nativePlayer = null;
  let nativeVideoID = null;
  let nativeOpen = false;

  function ensureNativeFullscreenHost() {
    if (nativeHost && nativeIframe && nativeCloseBtn) return;

    nativeHost = document.createElement("div");
    nativeHost.className = "vimeo-native-fullscreen-host";
    nativeHost.setAttribute("data-vimeo-native-fullscreen-host", "");
    nativeHost.hidden = true;

    nativeCloseBtn = document.createElement("button");
    nativeCloseBtn.type = "button";
    nativeCloseBtn.className = "vimeo-native-fullscreen-host__close";
    nativeCloseBtn.setAttribute("aria-label", "Close video");
    nativeCloseBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.3 5.7a1 1 0 0 0-1.4 0L12 10.6 7.1 5.7A1 1 0 0 0 5.7 7.1L10.6 12l-4.9 4.9a1 1 0 1 0 1.4 1.4L12 13.4l4.9 4.9a1 1 0 0 0 1.4-1.4L13.4 12l4.9-4.9a1 1 0 0 0 0-1.4Z"/></svg>';
    nativeCloseBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeNativeFullscreenPlayer();
    });

    nativeIframe = document.createElement("iframe");
    nativeIframe.className = "vimeo-native-fullscreen-host__iframe";
    nativeIframe.setAttribute(
      "allow",
      "autoplay; fullscreen; encrypted-media; picture-in-picture",
    );
    nativeIframe.setAttribute("allowfullscreen", "");
    nativeIframe.setAttribute("frameborder", "0");
    nativeIframe.setAttribute("title", "Video player");

    nativeHost.appendChild(nativeCloseBtn);
    nativeHost.appendChild(nativeIframe);
    document.body.appendChild(nativeHost);

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && nativeOpen) closeNativeFullscreenPlayer();
    });
  }

  function closeNativeFullscreenPlayer() {
    nativeOpen = false;
    if (nativeHost) {
      nativeHost.hidden = true;
      nativeHost.classList.remove("is-open");
    }
    document.documentElement.classList.remove("is--vimeo-native-fullscreen");
    if (nativePlayer) {
      Promise.resolve(nativePlayer.pause()).catch(() => {});
      Promise.resolve(nativePlayer.exitFullscreen?.()).catch(() => {});
    }
  }

  function bindNativeFullscreenEvents(target) {
    let reachedFullscreen = false;
    target.on("ended", () => closeNativeFullscreenPlayer());
    target.on("fullscreenchange", ({ fullscreen }) => {
      if (fullscreen) {
        reachedFullscreen = true;
        return;
      }
      // Only dismiss after a real fullscreen session ends (not a failed request).
      if (reachedFullscreen && nativeOpen) closeNativeFullscreenPlayer();
      reachedFullscreen = false;
    });
  }

  // Mobile/tablet: show a real fullscreen Vimeo embed (native controls), then
  // request OS/Vimeo fullscreen so the system player can take over when allowed.
  function openNativeFullscreenPlayer(id) {
    ensureNativeFullscreenHost();

    nativeOpen = true;
    nativeHost.hidden = false;
    nativeHost.classList.add("is-open");
    document.documentElement.classList.add("is--vimeo-native-fullscreen");

    // Set src synchronously inside the tap (preserves the user gesture).
    // playsinline=0 helps iOS hand off to the OS player; controls=1 = native Vimeo UI.
    const src =
      `https://player.vimeo.com/video/${encodeURIComponent(id)}` +
      `?autoplay=1&muted=0&playsinline=0&controls=1&background=0&loop=0` +
      `&title=0&byline=0&portrait=0&dnt=1`;

    nativeIframe.src = src;
    nativeVideoID = id;

    if (typeof Vimeo === "undefined" || !Vimeo.Player) {
      // Embed still autoplays via the URL even without the Player API.
      return Promise.resolve();
    }

    nativePlayer = new Vimeo.Player(nativeIframe);
    bindNativeFullscreenEvents(nativePlayer);

    return nativePlayer
      .ready()
      .then(() =>
        Promise.all([
          Promise.resolve(nativePlayer.play()).catch(() => {}),
          Promise.resolve(nativePlayer.requestFullscreen()).catch(() => {}),
        ]),
      )
      .catch((error) => {
        console.warn("Native Vimeo fullscreen could not start:", error);
      });
  }

  // Remove leftover thumbnail fullscreen control.
  openButtons.forEach((trigger) => {
    trigger.querySelector('[data-vimeo-preview-control="fullscreen"]')?.remove();
  });

  // Desktop: custom lightbox. Mobile/tablet: native Vimeo fullscreen player.
  openButtons.forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const vid = btn.getAttribute("data-vimeo-lightbox-id");
      if (!vid) return;

      if (tabletQuery.matches) {
        openNativeFullscreenPlayer(vid);
        return;
      }

      const img = btn.querySelector("[data-vimeo-lightbox-placeholder], img");
      openLightbox(vid, img).catch((error) =>
        console.warn("Vimeo lightbox could not be opened:", error));
    });
  });
}

// ----------------------- products slider (Swiper) ----------------------- //

function initProductsSlider() {
  if (typeof Swiper === "undefined") return;

  const gap =
    parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5;

  document.querySelectorAll(".swiper.is--products-slider").forEach((el) => {
    const section = el.closest(".is--home-products");
    const prevEl = section?.querySelector(".swiper-btn.is--prev");
    const nextEl = section?.querySelector(".swiper-btn.is--next");

    const config = {
      slidesPerView: 1,
      spaceBetween: gap,
      grabCursor: true,
      breakpoints: {
        992: {
          slidesPerView: 3,
        },
      },
    };

    if (prevEl && nextEl) {
      config.navigation = { prevEl, nextEl };
    }

    new Swiper(el, config);
  });
}

// ----------------------- navbar scroll state ----------------------- //

function initNavbarScroll() {
  const navbar = document.querySelector(".navbar");
  if (!navbar) return;

  const threshold = 200;

  function updateNavbar() {
    if (navbar.classList.contains("is--menu-open")) return;
    navbar.classList.toggle("is--scrolled", window.scrollY > threshold);
  }

  updateNavbar();
  window.addEventListener("scroll", updateNavbar, { passive: true });
}

// ----------------------- navbar mobile menu ----------------------- //

function initNavbarMenu() {
  const navbar = document.querySelector(".navbar");
  if (!navbar) return;

  const trigger = navbar.querySelector(".navbar-menu-trigger");
  const menu =
    navbar.querySelector(".navbar--menu") ||
    navbar.querySelector(".navl--menu");
  if (!trigger || !menu) return;

  const mobileQuery = window.matchMedia("(max-width: 991px)");
  let isOpen = false;

  if (!trigger.hasAttribute("role")) {
    trigger.setAttribute("role", "button");
  }
  if (!trigger.hasAttribute("tabindex")) {
    trigger.setAttribute("tabindex", "0");
  }
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", menu.id || "navbar-mobile-menu");
  if (!menu.id) menu.id = "navbar-mobile-menu";

  function setOpen(open) {
    if (open === isOpen) return;
    isOpen = open;
    navbar.classList.toggle("is--menu-open", open);
    document.body.classList.toggle("is--navbar-menu-open", open);
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function toggleMenu() {
    if (!mobileQuery.matches) return;
    setOpen(!isOpen);
  }

  trigger.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleMenu();
  });

  trigger.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleMenu();
    }
  });

  document.addEventListener("click", (e) => {
    if (!isOpen || !mobileQuery.matches) return;
    if (trigger.contains(e.target)) return;
    if (menu.contains(e.target)) {
      if (e.target.closest("a")) setOpen(false);
      return;
    }
    setOpen(false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen && mobileQuery.matches) setOpen(false);
  });

  mobileQuery.addEventListener("change", (e) => {
    if (!e.matches) setOpen(false);
  });
}

// Initialize Vimeo Lightbox (Advanced)
document.addEventListener("DOMContentLoaded", function () {
  initVimeoLightboxAdvanced();
  initProductsSlider();
  initNavbarScroll();
  initNavbarMenu();
});

// ----------------------- directional list hover ----------------------- //

function initDirectionalListHover() {
  const directionMap = {
    top: "translateY(-100%)",
    bottom: "translateY(100%)",
    left: "translateX(-100%)",
    right: "translateX(100%)",
  };

  document.querySelectorAll("[data-directional-hover]").forEach((container) => {
    const type = container.getAttribute("data-type") || "all";

    container
      .querySelectorAll("[data-directional-hover-item]")
      .forEach((item) => {
        const tile = item.querySelector("[data-directional-hover-tile]");
        if (!tile) return;

        item.addEventListener("mouseenter", (e) => {
          const dir = getDirection(e, item, type);
          tile.style.transition = "none";
          tile.style.transform = directionMap[dir] || "translate(0, 0)";
          void tile.offsetHeight;
          tile.style.transition = "";
          tile.style.transform = "translate(0%, 0%)";
          item.setAttribute("data-status", `enter-${dir}`);
        });

        item.addEventListener("mouseleave", (e) => {
          const dir = getDirection(e, item, type);
          item.setAttribute("data-status", `leave-${dir}`);
          tile.style.transform = directionMap[dir] || "translate(0, 0)";
        });
      });

    function getDirection(event, el, type) {
      const { left, top, width: w, height: h } = el.getBoundingClientRect();
      const x = event.clientX - left;
      const y = event.clientY - top;

      if (type === "y") return y < h / 2 ? "top" : "bottom";
      if (type === "x") return x < w / 2 ? "left" : "right";

      const distances = {
        top: y,
        right: w - x,
        bottom: h - y,
        left: x,
      };

      return Object.entries(distances).reduce((a, b) =>
        a[1] < b[1] ? a : b,
      )[0];
    }
  });
}

// Initialize Directional List Hover
document.addEventListener("DOMContentLoaded", () => {
  initDirectionalListHover();
});

// ----------------------- lightbox ----------------------- //

gsap.registerPlugin(Flip);

gsap.defaults({
  ease: "power4.inOut",
  duration: 0.8,
});

/** Gallery triggers live in [data-gallery]; lightbox UI may be a sibling. */
function getLightboxScope(gallery) {
  if (gallery.querySelector('[data-lightbox="wrapper"]')) return gallery;
  const parent = gallery.parentElement;
  if (parent?.querySelector('[data-lightbox="wrapper"]')) return parent;
  return gallery;
}

function createLightbox(
  container,
  { onStart, onOpen, onClose, onCloseComplete } = {},
) {
  const scope = getLightboxScope(container);
  const wrapper = scope.querySelector('[data-lightbox="wrapper"]');
  if (!wrapper) return;

  const elements = {
    wrapper,
    triggers: container.querySelectorAll('[data-lightbox="trigger"]'),
    triggerParents: container.querySelectorAll(
      '[data-lightbox="trigger-parent"]',
    ),
    items: wrapper.querySelectorAll('[data-lightbox="item"]'),
    nav: wrapper.querySelectorAll('[data-lightbox="nav"]'),
    counter: {
      current: wrapper.querySelector('[data-lightbox="counter-current"]'),
      total: wrapper.querySelector('[data-lightbox="counter-total"]'),
    },
    buttons: {
      prev: wrapper.querySelector('[data-lightbox="prev"]'),
      next: wrapper.querySelector('[data-lightbox="next"]'),
      close: wrapper.querySelector('[data-lightbox="close"]'),
    },
  };

  // Create our main timeline that will coordinate all animations
  const mainTimeline = gsap.timeline();

  // ————————— COUNTER ————————— //
  if (elements.counter.total) {
    elements.counter.total.textContent = elements.triggers.length;
  }

  // ————————— CLOSE FUNCTION ————————— //
  function closeLightbox() {
    onClose?.();

    mainTimeline.clear();

    const originalItem = container.querySelector('[data-lightbox="original"]');
    const originalParent = container.querySelector(
      '[data-lightbox="original-parent"]',
    );
    const activeLightboxSlide = elements.wrapper.querySelector(
      '[data-lightbox="item"].is-active',
    );

    gsap.killTweensOf([
      elements.wrapper,
      elements.nav,
      elements.triggerParents,
      elements.items,
      originalItem,
    ]);

    const tl = gsap.timeline({
      defaults: { ease: "power2.inOut" },
      onComplete: () => {
        elements.wrapper.classList.remove("is-active");

        elements.items.forEach((item) => {
          item.classList.remove("is-active");
          const lightboxImage = item.querySelector("img");
          if (lightboxImage) {
            lightboxImage.style.display = "";
          }
        });

        if (originalItem) {
          gsap.set(originalItem, { clearProps: "all" });
        }

        if (originalParent) {
          originalParent.parentElement?.style.removeProperty("height");
          originalParent.setAttribute("data-lightbox", "trigger");
          originalItem?.removeAttribute("data-lightbox");
        }

        gsap.set([...elements.items, ...elements.triggerParents], {
          clearProps: "all",
        });

        scope.removeEventListener("click", handleOutsideClick);
        onCloseComplete?.();
      },
    });

    // Flip thumbnail back into the grid (mirror of open)
    if (originalItem && originalParent) {
      const state = Flip.getState(originalItem);
      originalParent.appendChild(originalItem);
      tl.add(
        Flip.from(state, {
          targets: originalItem,
          absolute: true,
          duration: 0.6,
          ease: "power2.inOut",
        }),
        0,
      );
    }

    tl.to(
      elements.triggerParents,
      {
        autoAlpha: 1,
        duration: 0.5,
        stagger: 0.03,
        overwrite: true,
      },
      0,
    )
      .to(
        elements.nav,
        {
          autoAlpha: 0,
          y: "1rem",
          duration: 0.4,
          stagger: 0,
        },
        0,
      )
      .to(
        elements.wrapper,
        {
          backgroundColor: "rgba(0,0,0,0)",
          duration: 0.4,
        },
        0,
      );

    if (activeLightboxSlide && !originalItem) {
      tl.to(
        activeLightboxSlide,
        {
          autoAlpha: 0,
          duration: 0.4,
        },
        0,
      );
    }

    mainTimeline.add(tl);
  }

  // ————————— CLICK-OUTSIDE FUNCTIONALITY ————————— //
  function handleOutsideClick(event) {
    if (event.detail === 0) {
      return;
    }

    const clickedElement = event.target;
    const isOutside = !clickedElement.closest(
      '[data-lightbox="item"].is-active img, [data-lightbox="nav"], [data-lightbox="close"], [data-lightbox="trigger"]',
    );

    if (isOutside) {
      closeLightbox();
    }
  }

  // ————————— TOGGLE ACTIVE ITEM IN LIGHTBOX ————————— //
  function updateActiveItem(index) {
    elements.items.forEach((item) => item.classList.remove("is-active"));
    elements.items[index].classList.add("is-active");

    if (elements.counter.current) {
      elements.counter.current.textContent = index + 1;
    }
  }

  // ————————— CLICK TO OPEN ————————— //
  elements.triggers.forEach((trigger, index) => {
    trigger.addEventListener("click", () => {
      // On start of open callback
      onStart?.();

      // Clear any running animations before starting new ones
      mainTimeline.clear();
      gsap.killTweensOf([
        elements.wrapper,
        elements.nav,
        elements.triggerParents,
      ]);

      const img = trigger.querySelector("img");
      const state = Flip.getState(img);

      // Store the trigger's current height before the FLIP animation
      // So the grid does not collapse
      const triggerRect = trigger.getBoundingClientRect();
      trigger.parentElement.style.height = `${triggerRect.height}px`;

      // Save element and parent that was clicked
      trigger.setAttribute("data-lightbox", "original-parent");
      img.setAttribute("data-lightbox", "original");

      // Set correct lightbox item to visible
      updateActiveItem(index);

      // Start listening for clicks outside of lightbox (scope covers sibling wrapper)
      scope.addEventListener("click", handleOutsideClick);

      const tl = gsap.timeline({
        onComplete: () => {
          // On open callback
          onOpen?.();
        },
      });
      elements.wrapper.classList.add("is-active");
      const targetItem = elements.items[index];

      // Hide the original image in the lightbox item
      const lightboxImage = targetItem.querySelector("img");
      if (lightboxImage) {
        lightboxImage.style.display = "none";
      }

      // Fade out other grid items
      const triggerParent = trigger.closest('[data-lightbox="trigger-parent"]');
      elements.triggerParents.forEach((parent) => {
        if (parent !== triggerParent) {
          gsap.to(parent, {
            autoAlpha: 0,
            duration: 0.4,
            stagger: 0.02,
            overwrite: true,
          });
        }
      });

      // Flip clicked image into lightbox
      if (!targetItem.contains(img)) {
        targetItem.appendChild(img);
        tl.add(
          Flip.from(state, {
            targets: img,
            absolute: true,
            duration: 0.6,
            ease: "power2.inOut",
          }),
          0,
        );
      }

      // Animate in our navigation and background
      tl.to(
        elements.wrapper,
        {
          backgroundColor: "rgba(0,0,0,0.75)",
          duration: 0.6,
        },
        0,
      ).fromTo(
        elements.nav,
        {
          autoAlpha: 0,
          y: "1rem",
        },
        {
          autoAlpha: 1,
          y: "0rem",
          duration: 0.6,
          stagger: { each: 0.05, from: "center" },
        },
        0.2,
      );

      // Add this timeline to our main timeline
      mainTimeline.add(tl);
    });
  });

  // ————————— NAV BUTTONS ————————— //
  if (elements.buttons.next) {
    elements.buttons.next.addEventListener("click", () => {
      const currentIndex = Array.from(elements.items).findIndex((item) =>
        item.classList.contains("is-active"),
      );
      const nextIndex = (currentIndex + 1) % elements.items.length;
      updateActiveItem(nextIndex);
    });
  }

  if (elements.buttons.prev) {
    elements.buttons.prev.addEventListener("click", () => {
      const currentIndex = Array.from(elements.items).findIndex((item) =>
        item.classList.contains("is-active"),
      );
      const prevIndex =
        (currentIndex - 1 + elements.items.length) % elements.items.length;
      updateActiveItem(prevIndex);
    });
  }

  if (elements.buttons.close) {
    elements.buttons.close.addEventListener("click", closeLightbox);
  }

  // ————————— KEYBOARD NAV ————————— //
  document.addEventListener("keydown", (event) => {
    if (!elements.wrapper.classList.contains("is-active")) return;
    switch (event.key) {
      case "Escape":
        closeLightbox();
        break;
      case "ArrowRight":
        elements.buttons.next?.click();
        break;
      case "ArrowLeft":
        elements.buttons.prev?.click();
        break;
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  let wrappers = document.querySelectorAll("[data-gallery]");
  wrappers.forEach((wrapper) => {
    // SIMPLE INIT
    createLightbox(wrapper);

    //	SUPPORTED CALLBACKS:
    //  createLightbox(wrapper, {
    //    onStart: () => console.log("Starting"),
    //    onOpen: () => console.log("Open"),
    //    onClose: () => console.log("Closing"),
    //    onCloseComplete: () => console.log("Done")
    //  });
  });
});

// ----------------------- vimeo background video ----------------------- //

function initVimeoBGVideo() {
  // Select all elements that have [data-vimeo-bg-init]
  const vimeoPlayers = document.querySelectorAll("[data-vimeo-bg-init]");

  vimeoPlayers.forEach(function (vimeoElement, index) {
    // Add Vimeo URL ID to the iframe [src]
    // Looks like: https://player.vimeo.com/video/1019191082
    const vimeoVideoID = vimeoElement.getAttribute("data-vimeo-video-id");
    if (!vimeoVideoID) return;
    const vimeoVideoURL = `https://player.vimeo.com/video/${vimeoVideoID}?api=1&background=1&autoplay=0&loop=1&muted=1`;
    vimeoElement.querySelector("iframe").setAttribute("src", vimeoVideoURL);

    // Assign an ID to each element
    const videoIndexID = "vimeo-bg-index-" + index;
    vimeoElement.setAttribute("id", videoIndexID);

    const iframeID = vimeoElement.id;
    const player = new Vimeo.Player(iframeID);

    let videoAspectRatio;

    // Update Aspect Ratio if [data-vimeo-update-size="true"]
    if (vimeoElement.getAttribute("data-vimeo-update-size") === "true") {
      player.getVideoWidth().then(function (width) {
        player.getVideoHeight().then(function (height) {
          videoAspectRatio = height / width;
          const beforeEl = vimeoElement.querySelector(".vimeo-bg__before");
          if (beforeEl) {
            beforeEl.style.paddingTop = videoAspectRatio * 100 + "%";
          }
        });
      });
    }

    // Function to adjust video sizing
    function adjustVideoSizing() {
      const containerAspectRatio =
        (vimeoElement.offsetHeight / vimeoElement.offsetWidth) * 100;

      const iframeWrapper = vimeoElement.querySelector(
        ".vimeo-bg__iframe-wrapper",
      );
      if (iframeWrapper && videoAspectRatio) {
        if (containerAspectRatio > videoAspectRatio * 100) {
          iframeWrapper.style.width = `${
            (containerAspectRatio / (videoAspectRatio * 100)) * 100
          }%`;
        } else {
          iframeWrapper.style.width = "";
        }
      }
    }

    // Adjust video sizing initially
    if (vimeoElement.getAttribute("data-vimeo-update-size") === "true") {
      adjustVideoSizing();
      player.getVideoWidth().then(function () {
        player.getVideoHeight().then(function () {
          adjustVideoSizing();
        });
      });
    } else {
      adjustVideoSizing();
    }

    // Adjust video sizing on resize
    window.addEventListener("resize", adjustVideoSizing);

    // Loaded
    player.on("play", function () {
      vimeoElement.setAttribute("data-vimeo-loaded", "true");
    });

    // Autoplay
    if (vimeoElement.getAttribute("data-vimeo-autoplay") === "false") {
      // Autoplay = false
      player.pause();
    } else {
      // Autoplay = true
      // If paused-by-user === false, do scroll-based autoplay
      if (vimeoElement.getAttribute("data-vimeo-paused-by-user") === "false") {
        function checkVisibility() {
          const rect = vimeoElement.getBoundingClientRect();
          const inView = rect.top < window.innerHeight && rect.bottom > 0;
          inView ? vimeoPlayerPlay() : vimeoPlayerPause();
        }

        // Initial check
        checkVisibility();

        // Handle scroll
        window.addEventListener("scroll", checkVisibility);
      }
    }

    // Function: Play Video
    function vimeoPlayerPlay() {
      vimeoElement.setAttribute("data-vimeo-activated", "true");
      vimeoElement.setAttribute("data-vimeo-playing", "true");
      player.play();
    }

    // Function: Pause Video
    function vimeoPlayerPause() {
      player.pause();
    }

    // Paused
    player.on("pause", function () {
      vimeoElement.setAttribute("data-vimeo-playing", "false");
    });

    // Click: Play
    const playBtn = vimeoElement.querySelector('[data-vimeo-control="play"]');
    if (playBtn) {
      playBtn.addEventListener("click", function () {
        vimeoPlayerPlay();
      });
    }

    // Click: Pause
    const pauseBtn = vimeoElement.querySelector('[data-vimeo-control="pause"]');
    if (pauseBtn) {
      pauseBtn.addEventListener("click", function () {
        vimeoPlayerPause();
        // If paused by user => kill the scroll-based autoplay
        if (vimeoElement.getAttribute("data-vimeo-autoplay") === "true") {
          vimeoElement.setAttribute("data-vimeo-paused-by-user", "true");
          // Removing scroll listener (if you’d like)
          window.removeEventListener("scroll", checkVisibility);
        }
      });
    }
  });
}

// Initialize Vimeo Background Video
document.addEventListener("DOMContentLoaded", function () {
  initVimeoBGVideo();
});



