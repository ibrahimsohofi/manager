/**
 * Copy text to the clipboard.
 * navigator.clipboard only exists in secure contexts (https / localhost): on the shop network
 * the app is opened over plain http (http://192.168.x.x), so fall back to the legacy
 * hidden-textarea + execCommand("copy") path. Resolves to false when both paths fail.
 */
export async function copyText(value) {
  const text = String(value ?? "");
  if (!text) return false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied / document not focused: try the legacy path below
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-1000px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
