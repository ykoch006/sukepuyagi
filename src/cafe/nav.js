import * as THREE from "three";
// a coarse walkability grid over the floor and a* across it, so people walk
// round the tables instead of through them. paths are string-pulled afterwards.
const CELL = 0.15;
const CLEARANCE = 0.22;
export function createNav(bounds, obstacles) {
    const cols = Math.ceil((bounds.x1 - bounds.x0) / CELL);
    const rows = Math.ceil((bounds.z1 - bounds.z0) / CELL);
    const blocked = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
            const x = bounds.x0 + (c + 0.5) * CELL;
            const z = bounds.z0 + (r + 0.5) * CELL;
            for (const o of obstacles) {
                if (x > o.x0 - CLEARANCE && x < o.x1 + CLEARANCE && z > o.z0 - CLEARANCE && z < o.z1 + CLEARANCE) {
                    blocked[r * cols + c] = 1;
                    break;
                }
            }
        }
    const cellOf = (p) => {
        const c = Math.min(cols - 1, Math.max(0, Math.floor((p.x - bounds.x0) / CELL)));
        const r = Math.min(rows - 1, Math.max(0, Math.floor((p.y - bounds.z0) / CELL)));
        return r * cols + c;
    };
    const centre = (i) => new THREE.Vector2(bounds.x0 + ((i % cols) + 0.5) * CELL, bounds.z0 + (Math.floor(i / cols) + 0.5) * CELL);
    // nearest open cell, spiralling out (stand points can sit right against a chair)
    const open = (i) => {
        if (!blocked[i])
            return i;
        const c0 = i % cols;
        const r0 = Math.floor(i / cols);
        for (let d = 1; d < 12; d++)
            for (let dr = -d; dr <= d; dr++)
                for (let dc = -d; dc <= d; dc++) {
                    if (Math.max(Math.abs(dr), Math.abs(dc)) !== d)
                        continue;
                    const r = r0 + dr;
                    const c = c0 + dc;
                    if (r >= 0 && r < rows && c >= 0 && c < cols && !blocked[r * cols + c])
                        return r * cols + c;
                }
        return i;
    };
    const clear = (a, b) => {
        const steps = Math.ceil(a.distanceTo(b) / (CELL * 0.5));
        const p = new THREE.Vector2();
        for (let s = 1; s < steps; s++) {
            p.lerpVectors(a, b, s / steps);
            if (blocked[cellOf(p)])
                return false;
        }
        return true;
    };
    const find = (from, to) => {
        const start = open(cellOf(from));
        const goal = open(cellOf(to));
        const g = new Float32Array(cols * rows).fill(Infinity);
        const came = new Int32Array(cols * rows).fill(-1);
        const done = new Uint8Array(cols * rows);
        const heap = [];
        const push = (f, i) => {
            heap.push([f, i]);
            let k = heap.length - 1;
            while (k > 0) {
                const p = (k - 1) >> 1;
                if (heap[p][0] <= heap[k][0])
                    break;
                [heap[p], heap[k]] = [heap[k], heap[p]];
                k = p;
            }
        };
        const pop = () => {
            const top = heap[0];
            const last = heap.pop();
            if (heap.length) {
                heap[0] = last;
                let k = 0;
                for (;;) {
                    const l = k * 2 + 1;
                    const r = l + 1;
                    let m = k;
                    if (l < heap.length && heap[l][0] < heap[m][0])
                        m = l;
                    if (r < heap.length && heap[r][0] < heap[m][0])
                        m = r;
                    if (m === k)
                        break;
                    [heap[m], heap[k]] = [heap[k], heap[m]];
                    k = m;
                }
            }
            return top[1];
        };
        const gc = goal % cols;
        const gr = Math.floor(goal / cols);
        const h = (i) => Math.hypot((i % cols) - gc, Math.floor(i / cols) - gr);
        g[start] = 0;
        push(h(start), start);
        while (heap.length) {
            const i = pop();
            if (i === goal)
                break;
            if (done[i])
                continue;
            done[i] = 1;
            const c = i % cols;
            const r = Math.floor(i / cols);
            for (let dr = -1; dr <= 1; dr++)
                for (let dc = -1; dc <= 1; dc++) {
                    if (!dr && !dc)
                        continue;
                    const nr = r + dr;
                    const nc = c + dc;
                    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols)
                        continue;
                    const n = nr * cols + nc;
                    if (blocked[n] || done[n])
                        continue;
                    // no cutting corners diagonally past an obstacle
                    if (dr && dc && (blocked[r * cols + nc] || blocked[nr * cols + c]))
                        continue;
                    const cost = g[i] + (dr && dc ? Math.SQRT2 : 1);
                    if (cost < g[n]) {
                        g[n] = cost;
                        came[n] = i;
                        push(cost + h(n), n);
                    }
                }
        }
        if (came[goal] === -1 && goal !== start)
            return [to.clone()];
        const cells = [];
        for (let i = goal; i !== -1; i = came[i])
            cells.push(centre(i));
        cells.reverse();
        cells[0] = from.clone();
        cells.push(to.clone());
        // string pulling: keep only the corners that line of sight needs
        const out = [cells[0]];
        let anchor = 0;
        for (let k = 2; k < cells.length; k++) {
            if (!clear(cells[anchor], cells[k])) {
                out.push(cells[k - 1]);
                anchor = k - 1;
            }
        }
        out.push(cells[cells.length - 1]);
        return out.slice(1);
    };
    return { find };
}
