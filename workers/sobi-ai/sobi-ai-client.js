/* SOBI AI text-only browser client. No images, files, or local chat persistence. */
(() => {
  "use strict";
  const categories = { study:"کمک درسی", general:"سؤالات عمومی", club:"راهنمای باشگاه", tools:"ابزارهای کاربردی" };
  let selectedCategory = "general";
  let sending = false;
  const conversation = [];
  const $ = id => document.getElementById(id);
  const workerUrl = () => String(window.SOBI_AI_WORKER_URL || "").trim();

  function addMessage(role, content) {
    const host = $("sobiAiMessages");
    if (!host) return null;
    const item = document.createElement("div");
    item.className = "sobi-ai-message " + (role === "user" ? "sobi-ai-message-user" : "sobi-ai-message-assistant");
    const label = document.createElement("strong");
    label.textContent = role === "user" ? "شما" : "SOBI AI";
    const body = document.createElement("div");
    body.className = "sobi-ai-message-text";
    body.textContent = content;
    item.append(label, body);
    host.appendChild(item);
    host.scrollTop = host.scrollHeight;
    return body;
  }
  function setBusy(value) {
    sending = value;
    const button = document.querySelector('#c-ai button[onclick="sobiAiSendPreview()"]');
    const input = $("sobiAiPrompt");
    if (button) { button.disabled = value; button.textContent = value ? "در حال پاسخ‌گویی…" : "ارسال پیام"; }
    if (input) input.disabled = value;
  }

  window.sobiAiChoose = category => {
    if (!categories[category]) return;
    selectedCategory = category;
    document.querySelectorAll(".sobi-ai-tile").forEach(tile => {
      const active = tile.getAttribute("onclick") === "sobiAiChoose('" + category + "')";
      tile.setAttribute("aria-pressed", String(active));
      tile.style.borderColor = active ? "var(--gold)" : "";
    });
    const input = $("sobiAiPrompt");
    if (input) { input.placeholder = "سؤالت رو درباره «" + categories[category] + "» بنویس…"; input.focus(); }
  };

  window.sobiAiSendPreview = async () => {
    if (sending) return;
    const input = $("sobiAiPrompt");
    const question = String(input?.value || "").trim();
    if (!question) { alert("اول سؤالت رو بنویس."); return; }
    if (question.length > 4000) { alert("پیامت خیلی طولانیه؛ لطفاً کوتاه‌ترش کن."); return; }
    const token = window.session?.access_token || "";
    if (!token) { alert("برای استفاده از SOBI AI ابتدا وارد حساب عضویتت شو."); return; }
    const url = workerUrl();
    if (!url) {
      const state = $("sobiAiConnectionState");
      if (state) state.textContent = "اتصال Worker هنوز نهایی نشده است؛ آدرس رسمی Worker باید پس از انتشار ثبت شود.";
      alert("اتصال امن هوش مصنوعی هنوز تکمیل نشده است.");
      return;
    }
    addMessage("user", question);
    input.value = "";
    const pending = addMessage("assistant", "دارم پاسخت رو آماده می‌کنم…");
    setBusy(true);
    try {
      const previous = conversation.slice(-8).map(m => (m.role === "user" ? "عضو: " : "دستیار: ") + m.content).join("\n");
      const prompt = "موضوع گفتگو: " + categories[selectedCategory] +
        (previous ? "\n\nزمینه گفتگوی قبلی:\n" + previous : "") +
        "\n\nپیام جدید عضو:\n" + question +
        "\n\nبه پیام جدید پاسخ بده و در صورت نیاز از زمینه گفتگو استفاده کن.";
      const response = await fetch(url, {
        method:"POST",
        headers:{ "content-type":"application/json", authorization:"Bearer " + token },
        body:JSON.stringify({ prompt })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "ارتباط با هوش مصنوعی ناموفق بود.");
      if (typeof result.answer !== "string" || !result.answer.trim()) throw new Error("پاسخ معتبری دریافت نشد.");
      pending.textContent = result.answer.trim();
      conversation.push({ role:"user", content:question }, { role:"assistant", content:result.answer.trim() });
      if (conversation.length > 12) conversation.splice(0, conversation.length - 12);
    } catch (error) {
      pending.textContent = error?.message || "فعلاً امکان دریافت پاسخ وجود ندارد.";
    } finally { setBusy(false); input?.focus(); }
  };

  document.addEventListener("DOMContentLoaded", () => {
    const host = $("sobiAiMessages");
    if (host) {
      host.replaceChildren();
      host.setAttribute("aria-live","polite");
      addMessage("assistant","سلام! من SOBI AI هستم. موضوعت رو انتخاب کن و سؤالت رو بپرس. در این نسخه گفت‌وگو فقط تا وقتی صفحه بازه نگه داشته می‌شه.");
    }
    const input = $("sobiAiPrompt");
    if (input) input.addEventListener("keydown", event => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); window.sobiAiSendPreview(); }
    });
    const state = $("sobiAiConnectionState");
    if (!workerUrl() && state) state.textContent = "رابط چت آماده است؛ اتصال Worker پس از انتشار آدرس رسمی فعال می‌شود.";
    window.sobiAiChoose("general");
  });
})();
