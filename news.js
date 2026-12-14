// ----------------------- news share links ----------------------- //

function getShareTitle() {
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle?.content) return ogTitle.content.trim();

  const h1 = document.querySelector("h1");
  if (h1?.textContent) return h1.textContent.trim();

  return document.title;
}

async function copyPageUrl() {
  const url = window.location.href;

  try {
    await navigator.clipboard.writeText(url);
    return;
  } catch {
    // Fallback for older browsers or non-secure contexts
  }

  const input = document.createElement("textarea");
  input.value = url;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.left = "-9999px";
  document.body.appendChild(input);
  input.select();
  document.execCommand("copy");
  document.body.removeChild(input);
}

function showCopiedFeedback(copyLink) {
  const copied = copyLink.querySelector(".copied");
  if (!copied) return;

  clearTimeout(copyLink._copiedHideTimeout);
  // Force reflow so rapid re-clicks restart the fade-in
  copied.classList.remove("is-visible");
  void copied.offsetWidth;
  copied.classList.add("is-visible");

  copyLink._copiedHideTimeout = setTimeout(() => {
    copied.classList.remove("is-visible");
  }, 2000);
}

function initNewsShareLinks() {
  const shareContainer = document.querySelector(".container--720.is--share");
  if (!shareContainer) return;

  const links = shareContainer.querySelectorAll(
    ".div-block-14.is--share a.link-block",
  );
  // Live template currently has: copy link + LinkedIn
  if (links.length < 2) return;

  const pageUrl = window.location.href;
  const encodedUrl = encodeURIComponent(pageUrl);
  const encodedTitle = encodeURIComponent(getShareTitle());

  const [copyLink, linkedInLink, facebookLink, twitterLink] = links;

  copyLink.addEventListener("click", async (e) => {
    e.preventDefault();
    await copyPageUrl();
    showCopiedFeedback(copyLink);
  });
  copyLink.setAttribute("href", "#");
  copyLink.setAttribute("aria-label", "Copy link");

  if (linkedInLink) {
    linkedInLink.href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`;
    linkedInLink.target = "_blank";
    linkedInLink.rel = "noopener noreferrer";
    linkedInLink.setAttribute("aria-label", "Share on LinkedIn");
  }

  // Optional extras if added later in Webflow (order: copy, LinkedIn, Facebook, X)
  if (facebookLink) {
    facebookLink.href = `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`;
    facebookLink.target = "_blank";
    facebookLink.rel = "noopener noreferrer";
    facebookLink.setAttribute("aria-label", "Share on Facebook");
  }

  if (twitterLink) {
    twitterLink.href = `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`;
    twitterLink.target = "_blank";
    twitterLink.rel = "noopener noreferrer";
    twitterLink.setAttribute("aria-label", "Share on X");
  }
}

document.addEventListener("DOMContentLoaded", initNewsShareLinks);
