import * as THREE from "three";
import { buildFigure, HEAD_Y } from "./character";
const WALK = 1.5;
const CLIMB = 0.4;
// one person in the café: walks a path of waypoints, climbs onto a seat, then
// works there with small idle motions. no input of its own; the café drives it.
export class Patron {
    figure;
    x = 0;
    z = 0;
    y = 0;
    yaw = 0;
    state = "idle";
    seat = null;
    path = [];
    speed = 0;
    phase = 0;
    t = 0;
    from = new THREE.Vector3();
    fromYaw = 0;
    activity = "type";
    activityLeft = 6;
    glanceYaw = 0;
    // seed offsets this patron's idle cycles; rng drives activity choices
    seed;
    rng;
    afterRise = null;
    // called on reaching the end of a walk that has no seat at the end
    arrive = null;
    constructor(look, seed = Math.random() * 1000) {
        this.figure = buildFigure(look);
        this.seed = seed;
        this.rng = Math.floor(seed * 7919) % 233280;
    }
    // swap in a newly built figure, keeping where and how they are
    setLook(look) {
        const old = this.figure;
        const next = buildFigure(look);
        next.root.scale.copy(old.root.scale);
        old.root.parent?.add(next.root);
        disposeFigure(old);
        this.figure = next;
    }
    // take the figure out of the scene and free it
    dispose() {
        disposeFigure(this.figure);
    }
    place(x, z, yaw) {
        this.x = x;
        this.z = z;
        this.y = 0;
        this.yaw = yaw;
        this.state = "idle";
    }
    // walk the route, then climb onto the seat. if already seated, get up first.
    goTo(seat, route) {
        const start = () => {
            this.seat = seat;
            this.arrive = null;
            this.path = route.slice();
            this.state = "walk";
        };
        this.getUp(start);
    }
    // walk somewhere that isn't a seat (standing up first if need be), then call done
    walkTo(route, done = () => { }) {
        this.getUp(() => {
            this.seat = null;
            this.arrive = done;
            this.path = route.slice();
            this.state = "walk";
        });
    }
    getUp(start) {
        if (this.state === "seated" || this.state === "climb") {
            this.afterRise = start;
            this.from.set(this.x, this.y, this.z);
            this.t = 0;
            this.state = "rise";
        }
        else
            start();
    }
    // where they stand on the floor, for routing from wherever they are now
    get standPoint() {
        if (this.seat && (this.state === "seated" || this.state === "climb" || this.state === "rise"))
            return this.seat.stand.clone();
        return new THREE.Vector2(this.x, this.z);
    }
    update(dt, time) {
        if (this.state === "walk")
            this.walk(dt);
        else if (this.state === "climb" && this.seat) {
            this.t = Math.min(1, this.t + dt / CLIMB);
            const k = this.t * this.t * (3 - 2 * this.t);
            const s = this.seat;
            this.x = THREE.MathUtils.lerp(this.from.x, s.x, k);
            this.z = THREE.MathUtils.lerp(this.from.z, s.z, k);
            this.y = THREE.MathUtils.lerp(this.from.y, s.height, k) + Math.sin(k * Math.PI) * 0.12;
            this.yaw = lerpAngle(this.fromYaw, s.yaw, Math.min(1, k * 1.6));
            if (this.t >= 1) {
                this.state = "seated";
                this.activity = "type";
                this.activityLeft = 4 + this.rand() * 6;
            }
        }
        else if (this.state === "rise" && this.seat) {
            this.t = Math.min(1, this.t + dt / CLIMB);
            const k = this.t * this.t * (3 - 2 * this.t);
            const s = this.seat;
            this.x = THREE.MathUtils.lerp(this.from.x, s.stand.x, k);
            this.z = THREE.MathUtils.lerp(this.from.z, s.stand.y, k);
            this.y = THREE.MathUtils.lerp(this.from.y, 0, k) + Math.sin(k * Math.PI) * 0.1;
            if (this.t >= 1) {
                this.y = 0;
                this.state = "idle";
                this.seat = null;
                const next = this.afterRise;
                this.afterRise = null;
                next?.();
            }
        }
        else if (this.state === "seated")
            this.work(dt);
        this.pose(time);
    }
    walk(dt) {
        const target = this.path[0];
        if (!target) {
            // reached the stand point: turn and climb on
            this.speed = 0;
            if (this.seat) {
                this.from.set(this.x, this.y, this.z);
                this.fromYaw = this.yaw;
                this.t = 0;
                this.state = "climb";
            }
            else {
                this.state = "idle";
                const done = this.arrive;
                this.arrive = null;
                done?.();
            }
            return;
        }
        const dx = target.x - this.x;
        const dz = target.y - this.z;
        const d = Math.hypot(dx, dz);
        this.speed += (WALK - this.speed) * Math.min(1, dt * 6);
        const step = this.speed * dt;
        if (d <= step) {
            this.x = target.x;
            this.z = target.y;
            this.path.shift();
        }
        else {
            this.x += (dx / d) * step;
            this.z += (dz / d) * step;
            this.yaw = lerpAngle(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
        }
        this.phase += dt * (2.2 + this.speed * 1.55);
    }
    // seated idle: bursts of typing, a pause to rest, a look round the room, a sip
    work(dt) {
        this.activityLeft -= dt;
        if (this.activityLeft > 0)
            return;
        const r = this.rand();
        if (this.activity !== "type") {
            this.activity = "type";
            this.activityLeft = 5 + this.rand() * 10;
        }
        else if (r < 0.45) {
            this.activity = "rest";
            this.activityLeft = 2 + this.rand() * 4;
        }
        else if (r < 0.8) {
            this.activity = "glance";
            this.glanceYaw = (this.rand() - 0.5) * 1.4;
            this.activityLeft = 1.5 + this.rand() * 2;
        }
        else {
            this.activity = "sip";
            this.activityLeft = 2.6;
        }
    }
    pose(time) {
        const g = this.figure;
        g.root.position.set(this.x, this.y, this.z);
        g.root.rotation.y = this.yaw;
        const breathe = Math.sin(time * 2.1 + this.seed) * 0.008;
        const seated = this.state === "seated" || this.state === "climb";
        if (!seated) {
            // the /drive walk: the gumdrop rocks side to side and hops a little each step
            const amp = Math.min(1, this.speed / 2.1);
            const s = Math.sin(this.phase);
            g.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * amp + breathe;
            g.body.rotation.set(Math.min(0.12, this.speed * 0.022), 0, s * 0.12 * amp);
            g.arms[0].rotation.set(-s * 0.8 * amp, 0, 0.25);
            g.arms[1].rotation.set(s * 0.8 * amp, 0, -0.25);
            g.head.rotation.set(-g.body.rotation.x * 0.7, 0, -s * 0.06 * amp + Math.sin(time * 0.7 + this.seed) * 0.02);
            g.head.position.y = HEAD_Y;
        }
        else {
            g.body.position.y = breathe;
            g.body.rotation.z = 0;
            let lean = 0.1;
            let headX = 0.22;
            let headY = 0;
            let armL = -1.05;
            let armR = -1.05;
            let splay = 0.12;
            const a = this.activity;
            if (this.state === "climb") {
                armL = armR = -0.3;
                splay = 0.35;
                headX = 0;
            }
            else if (a === "type") {
                // small alternating taps, in uneven bursts
                const burst = Math.max(0, Math.sin(time * 1.3 + this.seed));
                armL += Math.sin(time * 17 + this.seed) * 0.05 * burst;
                armR += Math.sin(time * 19 + this.seed + 1.7) * 0.05 * burst;
                headX += Math.sin(time * 0.4 + this.seed) * 0.03;
            }
            else if (a === "rest") {
                lean = 0.02;
                headX = 0.05;
                armL = armR = -0.75;
                splay = 0.2;
            }
            else if (a === "glance") {
                lean = 0.04;
                headX = 0;
                headY = this.glanceYaw;
                armL = armR = -0.85;
            }
            else if (a === "sip") {
                const k = Math.sin(Math.min(1, (2.6 - this.activityLeft) / 2.6) * Math.PI);
                armR = -1.0 - k * 1.25;
                headX = 0.12 - k * 0.25;
                lean = 0.06;
            }
            // ease toward the target pose so activity changes never snap
            const e = 0.12;
            g.body.rotation.x += (lean - g.body.rotation.x) * e;
            g.head.rotation.x += (headX - g.head.rotation.x) * e;
            g.head.rotation.y += (headY - g.head.rotation.y) * e * 0.6;
            g.head.rotation.z = Math.sin(time * 0.5 + this.seed) * 0.02;
            g.arms[0].rotation.x += (armL - g.arms[0].rotation.x) * (a === "type" ? 0.5 : e);
            g.arms[1].rotation.x += (armR - g.arms[1].rotation.x) * (a === "type" ? 0.5 : e);
            g.arms[0].rotation.z += (splay - g.arms[0].rotation.z) * e;
            g.arms[1].rotation.z += (-splay - g.arms[1].rotation.z) * e;
        }
        g.hair.position.y = g.head.position.y;
        g.hair.rotation.x = g.head.rotation.x + Math.sin(time * 1.3 + this.seed) * 0.02;
        g.hair.rotation.y = g.head.rotation.y;
        g.hair.rotation.z = g.head.rotation.z + Math.sin(time * 0.9 + 1) * 0.03;
    }
    rand() {
        this.rng = (this.rng * 9301 + 49297) % 233280;
        return this.rng / 233280;
    }
}
function disposeFigure(f) {
    f.root.removeFromParent();
    f.root.traverse((o) => {
        if (!(o instanceof THREE.Mesh))
            return;
        o.geometry.dispose();
        for (const m of [o.material].flat()) {
            m.map?.dispose();
            m.dispose();
        }
    });
}
function lerpAngle(a, b, k) {
    const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    return a + d * k;
}
