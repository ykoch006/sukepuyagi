// what other people see you as. a quiet two-word name is picked the first time
// and kept; you can change it in the look panel. the server cleans names the
// same way, so what you type is what they see.
const KEY = "sukepuyagi.name";
const FIRST = ["quiet", "sleepy", "late", "soft", "rainy", "small", "slow", "warm", "still", "misty", "night", "paper", "low", "blue", "dim", "far"];
const SECOND = ["heron", "moth", "kettle", "lantern", "fox", "crane", "cat", "tanuki", "owl", "umbrella", "teacup", "sparrow", "bean", "puddle", "noodle", "frog"];
export function cleanName(name) {
    return name
        .normalize("NFC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N} ]/gu, "")
        .replace(/ +/g, " ")
        .trim()
        .slice(0, 20)
        .trim();
}
export function randomName() {
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    return `${pick(FIRST)} ${pick(SECOND)}`;
}
export function loadName() {
    try {
        const saved = cleanName(localStorage.getItem(KEY) ?? "");
        if (saved)
            return saved;
    }
    catch { }
    const name = randomName();
    saveName(name);
    return name;
}
export function saveName(name) {
    try {
        localStorage.setItem(KEY, name);
    }
    catch { }
}
