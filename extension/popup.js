const TOOL = "https://abdullah-delivers.github.io/email-auth-checker/";
const input = document.getElementById("domain");

// Pre-fill with the current tab's domain — one click, zero typing.
chrome.tabs?.query({ active: true, currentWindow: true }, (tabs) => {
  try {
    const host = new URL(tabs[0].url).hostname.replace(/^www\./, "");
    if (host && host.includes(".")) input.value = host;
  } catch (e) {}
  input.focus(); input.select();
});

function clean(v) {
  return v.trim().toLowerCase().replace(/^https?:\/\//, "")
    .split("@").pop().split("/")[0].split(":")[0].replace(/^www\./, "");
}
function go() {
  const d = clean(input.value);
  chrome.tabs.create({ url: d ? `${TOOL}?d=${encodeURIComponent(d)}` : TOOL });
}
document.getElementById("go").addEventListener("click", go);
input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
