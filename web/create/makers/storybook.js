// STUB
export function renderStorybook(container, story, imageUrls, { narrate }) {
  let index = 0;
  let audio;
  const article = document.createElement("article");
  const title = document.createElement("h3");
  const image = new Image();
  image.alt = "";
  const text = document.createElement("p");
  const controls = document.createElement("div");
  controls.className = "result-actions";
  const button = (label, action) => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", action);
    controls.append(element);
    return element;
  };
  const previous = button("Previous", () => show(index - 1));
  const next = button("Next", () => show(index + 1));
  const read = button("Read aloud", async () => {
    read.disabled = true;
    const page = index;
    try {
      const blob = await narrate(story.pages[page].text);
      if (page !== index || !container.isConnected) return;
      stopAudio();
      const player = new Audio(URL.createObjectURL(blob));
      audio = player;
      player.hidden = true;
      container.append(player);
      player.addEventListener("pause", () => stopAudio(player), { once: true });
      player.addEventListener("ended", () => stopAudio(player), { once: true });
      await player.play();
    } catch {
      stopAudio();
    } finally {
      read.disabled = false;
    }
  });
  function stopAudio(player = audio) {
    if (!player || player !== audio) return;
    audio = undefined;
    player.pause();
    URL.revokeObjectURL(player.src);
    player.remove();
  }
  function show(page) {
    stopAudio();
    index = page;
    image.src = imageUrls[story.pages[page].imageIndex];
    text.textContent = story.pages[page].text;
    previous.disabled = page === 0;
    next.disabled = page === story.pages.length - 1;
  }
  title.textContent = story.title;
  article.append(title, image, text, controls);
  container.replaceChildren(article);
  show(0);
}
