const RETRY_MIN = 1000;
const RETRY_MAX = 30000;
export function createNet(url, getLook, getName, on) {
    let ws = null;
    let me = null;
    let retry = RETRY_MIN;
    let timer = 0;
    let closed = false;
    // the seat you hold, resent after a reconnect so you keep it
    let wantSeat = null;
    const send = (msg) => {
        if (ws?.readyState === WebSocket.OPEN)
            ws.send(JSON.stringify(msg));
    };
    const connect = () => {
        if (closed || !url)
            return;
        const sock = new WebSocket(url);
        ws = sock;
        sock.onopen = () => {
            retry = RETRY_MIN;
            send({ t: "hello", look: getLook(), name: getName() });
        };
        sock.onmessage = (e) => {
            let m;
            try {
                m = JSON.parse(String(e.data));
            }
            catch {
                return;
            }
            if (m.t === "welcome") {
                me = m.id;
                on.welcome(m.id, m.peers, (m.history ?? []).map((h) => ({ ...h, scope: "room" })));
                if (wantSeat !== null)
                    send({ t: "seat", seat: wantSeat });
            }
            else if (m.t === "join")
                on.join({ id: m.id, look: m.look, name: m.name, seat: m.seat });
            else if (m.t === "name")
                on.name(m.id, m.name);
            else if (m.t === "said")
                on.said({ id: m.id, name: m.name, text: m.text, scope: m.scope, at: m.at });
            else if (m.t === "hush")
                on.hush();
            else if (m.t === "leave")
                on.leave(m.id);
            else if (m.t === "look")
                on.look(m.id, m.look);
            else if (m.t === "seat")
                on.seat(m.id, m.seat);
            else if (m.t === "deny") {
                if (wantSeat === m.seat)
                    wantSeat = null;
                on.deny(m.seat);
            }
            else if (m.t === "full")
                on.full();
        };
        sock.onclose = () => {
            if (ws !== sock)
                return;
            ws = null;
            const was = me;
            me = null;
            if (was !== null)
                on.offline();
            if (closed)
                return;
            // back off, with a little jitter so a restarted server isn't stampeded
            timer = window.setTimeout(connect, retry * (0.75 + Math.random() * 0.5));
            retry = Math.min(RETRY_MAX, retry * 2);
        };
    };
    // no server (a static-only build): stay on your own and never dial out
    if (url)
        connect();
    return {
        get online() {
            return me !== null;
        },
        get id() {
            return me;
        },
        seat(seat) {
            wantSeat = seat;
            send({ t: "seat", seat });
        },
        say(text, scope) {
            send({ t: "say", text, scope });
        },
        name(name) {
            send({ t: "name", name });
        },
        look(look) {
            send({ t: "look", look });
        },
        close() {
            closed = true;
            clearTimeout(timer);
            ws?.close();
        },
    };
}
// same origin in production (the server serves the site); vite proxies /ws in dev
export function serverUrl() {
    const set = import.meta.env.VITE_SERVER_URL;
    // "none" builds a solo café for static hosting
    if (set === "none")
        return null;
    if (set)
        return set;
    return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}
