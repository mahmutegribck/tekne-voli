// Kendiliğinden çıkan duyurular (hava, akıntı, gece, göç, imdat). Teknenin altında birer birer gösterilir.
// Oyuncunun yaptığı işe verilen anlık yanıtlar sıraya girmez, addFloatingText ile hemen yazılır.
import { LESSONS_PREFERENCE, readPreference, writePreference } from '../storage.js';

// Öğretici duyuru bu kadar gösterilince bırakılır; iki gösterim arasında en az bu kadar oyun süresi geçer.
const LESSON_LIMIT = 3;
const LESSON_GAP_SECONDS = 300;

let queue = [];
let current = null;
let clock = 0;
let lessonCounts = null;
const lessonShownAt = new Map();

function readLessons() {
    try { return JSON.parse(readPreference(LESSONS_PREFERENCE)) ?? {}; } catch { return {}; }
}

function canTeach(lesson) {
    lessonCounts ??= readLessons();
    return (lessonCounts[lesson] ?? 0) < LESSON_LIMIT && clock - (lessonShownAt.get(lesson) ?? -Infinity) >= LESSON_GAP_SECONDS;
}

function markTaught(lesson) {
    lessonCounts[lesson] = (lessonCounts[lesson] ?? 0) + 1;
    lessonShownAt.set(lesson, clock);
    writePreference(LESSONS_PREFERENCE, JSON.stringify(lessonCounts));
}

// getText sırası gelince çağrılır; duyuru o sırada geçersizse null döndürür ve atlanır. Metin birden çok satır olabilir.
// Aynı anahtarla bekleyen eski duyurunun yerini yenisi alır. urgent: öğretici ve bilgi duyurularının önüne geçer.
export function announce(key, getText, { color, seconds = 4, urgent = false, lesson = false }) {
    if (lesson && !canTeach(key)) return;
    queue = queue.filter(notice => notice.key !== key);
    const notice = { key, getText, color, seconds, urgent, lesson };
    const firstCalm = urgent ? queue.findIndex(waiting => !waiting.urgent) : -1;
    if (firstCalm < 0) queue.push(notice);
    else queue.splice(firstCalm, 0, notice);
}

// dt gerçek süredir; hızlandırılmış seyirde de duyuru okunacak kadar kalır.
export function updateNotices(dt) {
    clock += dt;
    if (current) {
        current.left -= dt;
        if (current.left <= 0) current = null;
    }
    while (!current && queue.length) {
        const { key, getText, color, seconds, lesson } = queue.shift();
        const text = getText();
        if (!text) continue;
        current = { lines: text.split('\n'), color, left: seconds };
        if (lesson) markTaught(key);
    }
}

export const currentNotice = () => current;

export function resetNotices() {
    queue = [];
    current = null;
}
