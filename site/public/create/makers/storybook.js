import { filterFor, paletteFor, readableColour } from "./theme.js";

const stylesheetUrl = new URL("./storybook.css", import.meta.url).href;
const mountedBooks = new WeakMap();

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, label = text) {
  const node = element("button", "", text);
  node.type = "button";
  node.setAttribute("aria-label", label);
  return node;
}

const BOOK_FONTS = {
  Photo: 'system-ui, sans-serif',
  Watercolour: 'Georgia, serif',
  Crayon: '"Comic Neue", "Chalkboard SE", "Comic Sans MS", cursive',
  Comic: '"Arial Black", Impact, system-ui, sans-serif',
  Pastel: 'Georgia, serif',
  Vintage: '"Book Antiqua", "Palatino Linotype", Georgia, serif',
};

export function applyBookStyle(root, style) {
  const [background, accent, text] = paletteFor(style);
  const type = style?.imageStyle;
  if (type) {
    root.dataset.imageStyle = type;
    root.style.setProperty("--book-filter", filterFor(style));
    if (Object.hasOwn(BOOK_FONTS, type)) root.style.setProperty("--book-font", BOOK_FONTS[type]);
  }
  if (background || type === "Watercolour") {
    const paper = background || "#faf0dd";
    const ink = readableColour(paper, text);
    root.style.setProperty("--book-paper", type === "Watercolour" ? `color-mix(in srgb, ${paper}, #faf0dd 22%)` : paper);
    root.style.setProperty("--book-ink", ink);
    root.style.setProperty("--book-highlight-ink", readableColour("#ffd867", ink));
  }
  if (accent) {
    root.style.setProperty("--book-accent", accent);
    root.style.setProperty("--book-action", accent);
    root.style.setProperty("--book-action-ink", readableColour(accent, text));
    root.style.setProperty("--book-control-ink", readableColour("#ffffff", text));
  }
}

export function renderStorybook(container, story, imageUrls, { narrate, style } = {}) {
  if (!Array.from(document.querySelectorAll("link[rel=stylesheet]")).some(link => link.href === stylesheetUrl)) {
    const link = element("link");
    link.rel = "stylesheet";
    link.href = stylesheetUrl;
    document.head.append(link);
  }

  mountedBooks.get(container)?.();
  const lifetime = new AbortController();
  const root = element("section", "sk-book");
  applyBookStyle(root, style);
  root.tabIndex = 0;
  root.setAttribute("aria-label", story.title);
  const pages = [{ text: story.title, imageIndex: 0 }, ...story.pages];
  const stage = element("div", "sk-book__stage");
  const controls = element("div", "sk-book__controls");
  const dots = element("div", "sk-book__dots");
  const previous = button("←", "Previous page");
  const next = button("→", "Next page");
  const read = button("🔊 Read to me");
  const autoplay = button("Auto-play");
  const print = button("Print / Save as PDF");
  const status = element("p", "sk-book__status");
  status.setAttribute("role", "status");
  controls.append(previous, next, read, autoplay, print);
  root.append(stage, dots, controls, status);
  container.replaceChildren(root);

  const wordsByPage = [];
  const sheets = pages.map((page, index) => {
    const sheet = element("article", "sk-book__sheet");
    const pictureUrl = imageUrls[page.imageIndex];
    if (pictureUrl) {
      const picture = element("img", "sk-book__picture");
      picture.src = pictureUrl;
      picture.alt = "";
      sheet.append(picture);
    }

    const copy = element(index === 0 ? "h2" : "p", "sk-book__copy");
    const words = [];
    for (const part of page.text.split(/(\s+)/)) {
      if (part.trim()) {
        const word = element("span", "", part);
        words.push(word);
        copy.append(word);
      } else {
        copy.append(part);
      }
    }
    wordsByPage.push(words);
    sheet.append(copy);
    stage.append(sheet);
    return sheet;
  });

  let index = 0;
  let auto = false;
  let playback = null;
  let touchStart = null;
  const cachedAudio = new Map();
  const observer = new MutationObserver(() => {
    if (!root.isConnected) dispose();
  });
  const pageDots = pages.map((_, pageIndex) => {
    const dot = button("•", pageIndex === 0 ? "Cover" : `Page ${pageIndex}`);
    dots.append(dot);
    dot.addEventListener("click", () => goTo(pageIndex));
    return dot;
  });

  function stopReading() {
    if (!playback) return;
    const { audio, url, frame, word } = playback;
    playback = null;
    observer.disconnect();
    cancelAnimationFrame(frame);
    word?.classList.remove("sk-book__word--active");
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
    }
    read.textContent = "🔊 Read to me";
    read.setAttribute("aria-label", read.textContent);
  }

  function setAuto(value) {
    auto = value;
    autoplay.setAttribute("aria-pressed", String(auto));
  }

  function showPage(direction = "") {
    stage.dataset.direction = direction;
    for (const [pageIndex, sheet] of sheets.entries()) {
      sheet.hidden = pageIndex !== index;
      pageDots[pageIndex].setAttribute("aria-current", pageIndex === index ? "page" : "false");
    }
    previous.disabled = index === 0;
    next.disabled = index === pages.length - 1;
    if ([previous, next].some(arrow => arrow.disabled && arrow === document.activeElement)) root.focus();
    read.disabled = autoplay.disabled = typeof narrate !== "function";
    status.textContent = "";
  }

  function goTo(pageIndex) {
    if (pageIndex === index || !pages[pageIndex]) return;
    stopReading();
    const direction = pageIndex > index ? "next" : "previous";
    index = pageIndex;
    showPage(direction);
    if (auto) void readPage();
  }

  async function readPage() {
    if (typeof narrate !== "function" || playback) return;
    const pageIndex = index;
    const request = {};
    playback = request;
    if (root.isConnected) observer.observe(document.body, { childList: true, subtree: true });
    status.textContent = "";
    read.textContent = "■ Stop reading";
    read.setAttribute("aria-label", read.textContent);

    try {
      if (!cachedAudio.has(pageIndex)) {
        const result = Promise.resolve().then(() => narrate(pages[pageIndex].text)).catch(error => {
          cachedAudio.delete(pageIndex);
          throw error;
        });
        cachedAudio.set(pageIndex, result);
      }
      const blob = await cachedAudio.get(pageIndex);
      if (playback !== request) return;

      request.url = URL.createObjectURL(blob);
      const audio = new Audio(request.url);
      request.audio = audio;
      const words = wordsByPage[pageIndex];
      const updateHighlight = () => {
        if (playback !== request) return;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          const position = Math.min(words.length - 1, Math.floor(audio.currentTime / audio.duration * words.length));
          const word = words[position];
          if (word !== request.word) {
            request.word?.classList.remove("sk-book__word--active");
            word?.classList.add("sk-book__word--active");
            request.word = word;
          }
        }
        request.frame = requestAnimationFrame(updateHighlight);
      };

      audio.addEventListener("ended", () => {
        if (playback !== request) return;
        stopReading();
        if (auto && pageIndex < pages.length - 1) goTo(pageIndex + 1);
        else setAuto(false);
      }, { once: true });
      audio.addEventListener("error", () => {
        if (playback === request) narrationFailed();
      }, { once: true });
      await audio.play();
      if (playback === request) updateHighlight();
    } catch {
      if (playback === request) narrationFailed();
    }
  }

  function narrationFailed() {
    cachedAudio.delete(index);
    stopReading();
    setAuto(false);
    status.textContent = "Couldn't play the narration. Tap Read to me to try again.";
  }

  previous.addEventListener("click", () => goTo(index - 1));
  next.addEventListener("click", () => goTo(index + 1));
  read.addEventListener("click", () => {
    if (playback) {
      stopReading();
      setAuto(false);
    } else {
      void readPage();
    }
  });
  autoplay.addEventListener("click", () => {
    setAuto(!auto);
    if (auto) void readPage();
    else stopReading();
  });

  root.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    goTo(index + (event.key === "ArrowLeft" ? -1 : 1));
  });
  stage.addEventListener("touchstart", event => {
    const touch = event.changedTouches[0];
    touchStart = { x: touch.clientX, y: touch.clientY };
  }, { passive: true });
  stage.addEventListener("touchcancel", () => { touchStart = null; });
  stage.addEventListener("touchend", event => {
    if (!touchStart) return;
    const touch = event.changedTouches[0];
    const x = touch.clientX - touchStart.x;
    const y = touch.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y)) goTo(index + (x < 0 ? 1 : -1));
  }, { passive: true });

  print.addEventListener("click", () => {
    root.dataset.print = "";
    window.addEventListener("afterprint", () => { delete root.dataset.print; }, {
      once: true,
      signal: lifetime.signal,
    });
    window.print();
  });

  function dispose() {
    lifetime.abort();
    stopReading();
    mountedBooks.delete(container);
  }
  mountedBooks.set(container, dispose);
  showPage();
  setAuto(false);
}
