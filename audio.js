// Musik latar (folder musik/) dan suara hitung mundur
const music = new Audio("musik/musik.mp3");
music.loop = true;
music.volume = 0.3;   // pelan agar perintah suara tetap terdengar

export function playMusic() {
  music.play().catch(() => {
    document.getElementById("voice").textContent = "Klik layar sekali untuk mengaktifkan musik.";
    addEventListener("pointerdown", () => music.play().catch(console.warn), { once: true });
  });
}
export function pauseMusic() { music.pause(); }
export function stopMusic() { music.pause(); music.currentTime = 0; }
export function say(text) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.pitch = 1.3;
  speechSynthesis.speak(u);
}
