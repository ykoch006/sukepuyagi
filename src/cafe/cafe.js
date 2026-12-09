import * as THREE from "three";
import { createLook } from "./look";
import { buildRoom, ROOM } from "./room";
import { createNav } from "./nav";
import { buildRain } from "./rain";
import { createCameraRig } from "./camera";
import { Patron } from "./patron";
import { loadLook } from "./wardrobe";
const RENDER_HEIGHT = 360;
// focused: draw on every display refresh (60, 120, 144…) for smooth motion
const FPS_FOCUSED = Infinity;
// still drawn while you work in another window, just rarely
const FPS_BACKGROUND = 8;
const CLICK_SLOP = 6;
// placeholder regulars until other people can be here; they show what a taken seat looks like
const REGULARS = [
    { look: { skin: "#d9b49a", hair: "#4a2c1c", coat: "#5b3a3a" }, seat: ["table by the counter", 1] },
    { look: { skin: "#f0d8c4", hair: "#c9c2b8", coat: "#2f4a3a", bag: "#6b5a40" }, seat: ["counter", 1] },
    { look: { skin: "#a8765a", hair: "#151515", coat: "#3a4660" }, seat: ["tatami room", 2] },
];
const BARISTA = { skin: "#e6c8b0", hair: "#2a1a10", coat: "#e9e2d0" };
export function createCafe(canvas, onStatus, onHover, onCarPass = () => { }, 
// while editing your look: where you are on screen, in css pixels, for the box round you
onBox = () => { }) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "low-power" });
    renderer.setPixelRatio(1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 80);
    const look = createLook(renderer, scene);
    const room = buildRoom(onCarPass);
    scene.add(room.group);
    const rig = createCameraRig(camera, room.cameraBoxes);
    const nav = createNav(room.navBounds, room.obstacles);
    const g = room.garden;
    const rains = [
        // the lane is narrow and walled in, so rain only needs to fill the gap
        buildRain({ x0: -16, x1: 16, z0: ROOM.z1 + 0.4, z1: ROOM.z1 + 6.1, y0: -0.2, y1: 9 }, 1400, -0.04),
        // the garden is under a sail; only the runoff off its low edge comes down
        buildRain({ x0: g.x0 + 0.1, x1: g.x1, z0: g.z0 + 0.05, z1: g.z0 + 0.3, y0: 0, y1: 2.7 }, 160),
    ];
    for (const r of rains)
        scene.add(r.object);
    const taken = new Map();
    const patrons = [];
    const laptops = new Map();
    const you = new Patron(loadLook(), 3.1);
    you.place(room.entrance.x, room.entrance.y, Math.PI);
    scene.add(you.figure.root);
    patrons.push(you);
    for (const r of REGULARS) {
        const seat = room.seats.filter((s) => s.label === r.seat[0])[r.seat[1]];
        const p = new Patron(r.look, seat.id * 13.7);
        p.place(seat.stand.x, seat.stand.y, seat.yaw);
        p.goTo(seat, []);
        scene.add(p.figure.root);
        patrons.push(p);
        taken.set(seat.id, p);
        setLaptop(p, seat, false);
    }
    const barista = new Patron(BARISTA, 77);
    barista.place(room.barista.x, room.barista.z, 0);
    barista.figure.root.scale.setScalar(1.08);
    scene.add(barista.figure.root);
    patrons.push(barista);
    function setLaptop(p, seat, glow) {
        const old = laptops.get(p);
        if (old)
            scene.remove(old);
        laptops.delete(p);
        if (!seat)
            return;
        const g = new THREE.Group();
        const shell = new THREE.MeshLambertMaterial({ color: "#3b3e45", flatShading: true });
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 0.22), shell);
        base.position.y = 0.008;
        g.add(base);
        // screen hinged at the far edge, facing back toward the sitter
        const hinge = new THREE.Group();
        hinge.position.set(0, 0.015, 0.11);
        hinge.rotation.x = -0.32;
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.21, 0.01), shell);
        lid.position.set(0, 0.105, 0);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.18), new THREE.MeshBasicMaterial({ color: glow ? "#cfe0ff" : "#8ea3c4" }));
        screen.position.set(0, 0.105, -0.006);
        screen.rotation.y = Math.PI;
        hinge.add(lid, screen);
        g.add(hinge);
        if (glow) {
            const l = new THREE.PointLight("#b8ccff", 0.8, 1.4, 2);
            l.position.set(0, 0.2, -0.15);
            g.add(l);
        }
        g.position.copy(seat.desk);
        g.rotation.y = seat.yaw;
        g.traverse((o) => (o.castShadow = true));
        scene.add(g);
        laptops.set(p, g);
    }
    // ── other people, as the server reports them ──
    const peers = new Map();
    const door = () => new THREE.Vector2(room.entrance.x, room.entrance.y);
    const seatById = (id) => (id === null ? null : (room.seats[id] ?? null));
    const freeSeatOf = (p) => {
        for (const [id, who] of taken)
            if (who === p)
                taken.delete(id);
    };
    const dropPeer = (p) => {
        setLaptop(p, null, false);
        p.dispose();
        const i = patrons.indexOf(p);
        if (i >= 0)
            patrons.splice(i, 1);
    };
    // arriving: in through the door and over to their seat. already here: just there.
    const addPeer = (id, look, seatId, arriving) => {
        removePeer(id, false);
        const p = new Patron(look, id * 31.7);
        const seat = seatById(seatId);
        // a seat you or a regular hold locally can't be shared; they stand by the door instead
        const free = seat && !taken.has(seat.id) ? seat : null;
        if (free && !arriving) {
            p.place(free.stand.x, free.stand.y, free.yaw);
            p.goTo(free, []);
        }
        else {
            // stand a little apart from anyone else at the door
            const k = peers.size;
            p.place(room.entrance.x + ((k % 3) - 1) * 0.35, room.entrance.y - 0.3 - Math.floor(k / 3) * 0.35, Math.PI);
            if (free)
                p.goTo(free, nav.find(p.standPoint, free.stand));
        }
        if (free)
            taken.set(free.id, p);
        scene.add(p.figure.root);
        patrons.push(p);
        peers.set(id, p);
    };
    // leaving: they walk out of the door, unless it's all at once (lost connection)
    const removePeer = (id, walkOut = true) => {
        const p = peers.get(id);
        if (!p)
            return;
        peers.delete(id);
        freeSeatOf(p);
        setLaptop(p, null, false);
        if (!walkOut)
            return dropPeer(p);
        // dropped after this frame's update loop, which is iterating the patron list
        p.walkTo(nav.find(p.standPoint, door()), () => queueMicrotask(() => dropPeer(p)));
    };
    const peerSeat = (id, seatId) => {
        const p = peers.get(id);
        if (!p)
            return;
        freeSeatOf(p);
        setLaptop(p, null, false);
        const seat = seatById(seatId);
        if (seat && !taken.has(seat.id)) {
            taken.set(seat.id, p);
            p.goTo(seat, nav.find(p.standPoint, seat.stand));
        }
        else
            p.walkTo([]);
    };
    // you held a seat while offline that someone else had: you get up
    const standUp = () => {
        if (!you.seat)
            return;
        taken.delete(you.seat.id);
        setLaptop(you, null, false);
        you.walkTo([]);
        wasSeated = false;
    };
    // marker over the seat under the pointer
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: "#ffe7c2", fog: false }));
    marker.visible = false;
    scene.add(marker);
    let hovered = null;
    // ── state ──
    let view = "room";
    let wasSeated = false;
    let lastStatus = "";
    const status = () => {
        const phase = you.state === "seated" ? "seated" : you.seat ? "walking" : "arriving";
        const s = { phase, seat: you.seat?.label ?? null, view };
        const key = JSON.stringify(s);
        if (key === lastStatus)
            return;
        lastStatus = key;
        onStatus(s);
    };
    // when connected, a seat is asked for and you only walk once the server says
    // it's yours; offline, you just go
    let ask = null;
    const sitAt = (seat) => {
        if (taken.has(seat.id) && taken.get(seat.id) !== you)
            return;
        if (you.seat === seat)
            return;
        if (ask)
            ask(seat.id);
        else
            goSit(seat);
    };
    const goSit = (seat) => {
        if (you.seat === seat)
            return;
        const holder = taken.get(seat.id);
        if (holder && holder !== you)
            return;
        if (you.seat)
            taken.delete(you.seat.id);
        taken.set(seat.id, you);
        setLaptop(you, null, false);
        you.goTo(seat, nav.find(you.standPoint, seat.stand));
        if (view === "seat" && !editing)
            frameSeat(seat);
    };
    const frameSeat = (seat) => rig.frame({
        focus: new THREE.Vector3(seat.x, seat.height + 0.55, seat.z),
        yaw: seat.yaw + Math.PI + 0.55,
        pitch: 0.42,
        dist: 2.4,
    });
    const frameRoom = () => rig.frame({ focus: new THREE.Vector3(0, 0.9, 0.2), yaw: Math.PI * 0.3, pitch: 0.5, dist: 8.5 });
    // ── editing your look: face you, keep you framed, draw a box round you ──
    let editing = null;
    const editFocus = () => {
        const f = new THREE.Vector3(you.x, you.y + 0.62, you.z);
        // nudge the framing so you sit clear of the panel
        if (editing === "side") {
            const yaw = rig.view.yaw;
            f.x += Math.cos(yaw) * 0.38;
            f.z -= Math.sin(yaw) * 0.38;
        }
        else if (editing === "bottom")
            f.y -= 0.42;
        return f;
    };
    const editLook = (layout) => {
        const was = editing;
        editing = layout;
        if (!layout) {
            onBox(null);
            setView(view);
            return;
        }
        if (was)
            return;
        // face them, from whichever nearby angle has room to stand back
        const focus = new THREE.Vector3(you.x, you.y + 0.62, you.z);
        let best = { yaw: you.yaw + 0.35, room: 0 };
        for (const d of [0.35, -0.35, 0.8, -0.8, 1.3, -1.3, 1.8, -1.8]) {
            const r = rig.room(focus, you.yaw + d, 0.12, 2.2);
            if (r > best.room + 0.05)
                best = { yaw: you.yaw + d, room: r };
            if (r >= 2.2)
                break;
        }
        rig.frame({ yaw: best.yaw, pitch: 0.12, dist: 2.2 });
        rig.frame({ focus: editFocus() });
    };
    const corner = new THREE.Vector3();
    const overHead = new THREE.Vector3();
    const placeBox = () => {
        const r = canvas.getBoundingClientRect();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const cx of [-0.36, 0.36])
            for (const cy of [-0.02, 1.22])
                for (const cz of [-0.36, 0.36]) {
                    corner.set(cx, cy, cz).applyMatrix4(you.figure.root.matrixWorld).project(camera);
                    if (corner.z > 1)
                        return onBox(null);
                    x0 = Math.min(x0, corner.x);
                    x1 = Math.max(x1, corner.x);
                    y0 = Math.min(y0, corner.y);
                    y1 = Math.max(y1, corner.y);
                }
        onBox({ left: r.left + ((x0 + 1) / 2) * r.width, top: r.top + ((1 - y1) / 2) * r.height, width: ((x1 - x0) / 2) * r.width, height: ((y1 - y0) / 2) * r.height });
    };
    const setView = (v) => {
        view = v;
        if (v === "seat" && you.seat)
            frameSeat(you.seat);
        else
            frameRoom();
        status();
    };
    // ── input: drag to look, click a seat to sit, scroll to zoom ──
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const picks = room.seats.map((s) => s.pick);
    let down = null;
    let moved = 0;
    let pointer = null;
    // every finger or mouse currently pressed, for two-finger pinch zoom
    const pressed = new Map();
    let pinch = null;
    const spread = () => {
        const [a, b] = [...pressed.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const seatAt = (x, y) => {
        const r = canvas.getBoundingClientRect();
        ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        const hit = ray.intersectObjects(picks, false)[0];
        return hit ? hit.object.userData.seat : null;
    };
    const pd = (e) => {
        pressed.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pressed.size === 2) {
            // a second finger: this is a pinch, not a drag or a tap
            pinch = spread();
            down = null;
            return;
        }
        if (pressed.size > 2)
            return;
        down = { x: e.clientX, y: e.clientY, id: e.pointerId };
        moved = 0;
        try {
            canvas.setPointerCapture(e.pointerId);
        }
        catch { }
    };
    const pm = (e) => {
        if (e.pointerType === "mouse")
            pointer = { x: e.clientX, y: e.clientY };
        const prev = pressed.get(e.pointerId);
        if (prev)
            pressed.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch !== null && pressed.size === 2) {
            const d = spread();
            rig.zoom((pinch - d) * 4);
            pinch = d;
            return;
        }
        if (!down || down.id !== e.pointerId || !prev)
            return;
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > CLICK_SLOP)
            rig.orbit(dx, dy);
    };
    const pu = (e) => {
        pressed.delete(e.pointerId);
        if (pressed.size < 2)
            pinch = null;
        if (down && down.id === e.pointerId && moved <= CLICK_SLOP) {
            const s = seatAt(e.clientX, e.clientY);
            if (s)
                sitAt(s);
        }
        if (down?.id === e.pointerId)
            down = null;
    };
    const cancel = (e) => {
        pressed.delete(e.pointerId);
        if (pressed.size < 2)
            pinch = null;
        down = null;
    };
    const leave = () => (pointer = null);
    const wheel = (e) => {
        e.preventDefault();
        rig.zoom(e.deltaY);
    };
    canvas.addEventListener("pointerdown", pd);
    canvas.addEventListener("pointermove", pm);
    canvas.addEventListener("pointerup", pu);
    canvas.addEventListener("pointercancel", cancel);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("wheel", wheel, { passive: false });
    const updateHover = (time) => {
        const s = pointer && !down ? seatAt(pointer.x, pointer.y) : null;
        if (s !== hovered) {
            hovered = s;
            const who = s ? taken.get(s.id) : undefined;
            canvas.style.cursor = s ? (who && who !== you ? "not-allowed" : "pointer") : "";
            onHover(s ? (who === you ? `${s.label} · yours` : who ? `${s.label} · taken` : s.label) : null);
        }
        const free = hovered && !taken.has(hovered.id);
        marker.visible = !!free;
        if (hovered && free)
            marker.position.set(hovered.x, hovered.height + 1.35 + Math.sin(time * 3) * 0.04, hovered.z);
        marker.rotation.y = time * 1.5;
    };
    // ── sizing: render small, scale up crisp ──
    const resize = () => {
        const w = canvas.clientWidth || 1;
        const h = canvas.clientHeight || 1;
        const k = Math.min(1, RENDER_HEIGHT / h);
        const lw = Math.max(1, Math.round(w * k));
        const lh = Math.max(1, Math.round(h * k));
        renderer.setSize(lw, lh, false);
        look.resize(lw, lh);
        camera.aspect = w / h;
        camera.fov = Math.min(75, 55 / Math.sqrt(Math.min(1, camera.aspect)));
        camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    // ── loop ──
    let raf = 0;
    let last = performance.now();
    let pending = 0;
    let clock = 0;
    let shadowAge = Infinity;
    renderer.shadowMap.autoUpdate = false;
    const frame = (now) => {
        raf = requestAnimationFrame(frame);
        pending += (now - last) / 1000;
        last = now;
        const fps = document.hasFocus() ? FPS_FOCUSED : FPS_BACKGROUND;
        if (fps !== Infinity && pending < 1 / fps - 0.002)
            return;
        // throttled tabs hand us long gaps: catch up in small steps so walks keep real time
        const dt = Math.min(2, pending);
        pending = 0;
        for (let left = dt; left > 1e-4; left -= 0.1) {
            const step = Math.min(0.1, left);
            clock += step;
            for (const p of patrons)
                p.update(step, clock);
        }
        // the barista turns now and then, as if moving between the machine and the counter
        barista.yaw = Math.sin(clock * 0.15) * 0.9;
        const seated = you.state === "seated";
        if (seated && !wasSeated && you.seat) {
            setLaptop(you, you.seat, true);
            if (view === "room" && !editing)
                setView("seat");
        }
        wasSeated = seated;
        // other people get a laptop once they've sat down
        for (const p of peers.values()) {
            const has = laptops.has(p);
            if (p.state === "seated" && !has && p.seat)
                setLaptop(p, p.seat, false);
            else if (p.state !== "seated" && has)
                setLaptop(p, null, false);
        }
        for (const r of rains)
            r.update(Math.min(dt, 0.1));
        rig.update(Math.min(dt, 0.25));
        room.update(clock, camera.position);
        updateHover(clock);
        status();
        // the room is still; only redraw shadows while someone is moving, plus now and then
        shadowAge += dt;
        if (patrons.some((p) => p.state !== "seated" && p.state !== "idle") || shadowAge > 0.5) {
            renderer.shadowMap.needsUpdate = true;
            shadowAge = 0;
        }
        if (editing)
            rig.frame({ focus: editFocus() });
        look.render(camera, clock);
        if (editing)
            placeBox();
    };
    raf = requestAnimationFrame(frame);
    status();
    return {
        setView,
        editLook,
        setLook: (look) => {
            you.setLook(look);
        },
        sit: (id) => room.seats[id] && sitAt(room.seats[id]),
        // ── the network's view of the room ──
        // pass a function to ask the server for seats; null to go back to sitting freely
        setAsk: (fn) => (ask = fn),
        // the server confirmed your seat
        confirmSeat: (id) => {
            const seat = seatById(id);
            if (seat)
                goSit(seat);
        },
        get yourSeat() {
            return you.seat?.id ?? null;
        },
        // replace everyone with the server's list; if one of them has your seat, you get up
        setPeers: (list) => {
            for (const id of [...peers.keys()])
                removePeer(id, false);
            if (you.seat && list.some((p) => p.seat === you.seat.id))
                standUp();
            for (const p of list)
                addPeer(p.id, p.look, p.seat, false);
        },
        addPeer: (id, look) => addPeer(id, look, null, true),
        removePeer: (id) => removePeer(id),
        peerLook: (id, look) => peers.get(id)?.setLook(look),
        peerSeat,
        clearPeers: () => {
            for (const id of [...peers.keys()])
                removePeer(id, false);
        },
        get peerCount() {
            return peers.size;
        },
        // just above someone's head on screen, in css pixels (null for you); null if out of view
        headAt: (id) => {
            const p = id === null ? you : peers.get(id);
            if (!p)
                return null;
            overHead.set(0, 1.25, 0).applyMatrix4(p.figure.root.matrixWorld).project(camera);
            if (overHead.z > 1 || Math.abs(overHead.x) > 1.1 || Math.abs(overHead.y) > 1.1)
                return null;
            const r = canvas.getBoundingClientRect();
            return { x: r.left + ((overHead.x + 1) / 2) * r.width, y: r.top + ((1 - overHead.y) / 2) * r.height };
        },
        debug: { you, room, nav, rig, renderer, peers },
        get view() {
            return view;
        },
        dispose: () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
            canvas.removeEventListener("pointerdown", pd);
            canvas.removeEventListener("pointermove", pm);
            canvas.removeEventListener("pointerup", pu);
            canvas.removeEventListener("pointercancel", cancel);
            canvas.removeEventListener("pointerleave", leave);
            canvas.removeEventListener("wheel", wheel);
            look.dispose();
            scene.traverse((o) => {
                const mesh = o;
                mesh.geometry?.dispose();
                const mat = mesh.material;
                if (Array.isArray(mat))
                    mat.forEach((m) => m.dispose());
                else
                    mat?.dispose();
            });
            renderer.dispose();
        },
    };
}
