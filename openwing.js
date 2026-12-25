// Page side of the browser version: runs the core in a worker, hands its packets to the game (core_link.gd) and
// reads the radio through the browser's Gamepad API.
window.OpenWing = (() => {
    const PACKET = 152;
    let worker = null, states = [], texts = [], log = '', alive = false, code = 0, lastPad = '';
    const post = (lines) => { if (worker) worker.postMessage({ lines }); };

    function padLine() {
        const pads = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter((p) => p && p.connected);
        if (!pads.length) return 'pad none';
        const ids = (p) => {   // Chrome: "Name (Vendor: 1209 Product: 4f54)", Firefox: "1209-4f54-Name"
            const m = p.id.match(/Vendor:\s*([0-9a-f]{1,4}).*Product:\s*([0-9a-f]{1,4})/i) || p.id.match(/^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i);
            return m ? [parseInt(m[1], 16), parseInt(m[2], 16)] : [0, 0];
        };
        const p = pads.find((q) => ids(q)[0] === 0x1209 && ids(q)[1] === 0x4f54) || pads[0];
        const axes = p.axes.map((v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
        const name = p.id.replace(/\s*\(.*Vendor:.*\)/i, '').replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').replace(/\s+/g, ' ') || 'joystick';
        return ['pad', ...ids(p), axes.length, p.buttons.length, ...axes, ...p.buttons.map((b) => +b.pressed), name].join(' ');
    }
    // Polled faster than the picture is drawn, so the sticks do not wait for a frame.
    setInterval(() => {
        if (!worker || api.virtual) return;
        const line = padLine();
        if (line !== lastPad) { lastPad = line; post(line); }
    }, 4);

    const api = {
        virtual: false,
        start(args, obstacles) {
            api.stop();
            const list = args.split('\n');
            api.virtual = list.includes('--virtual-tx');
            states = []; texts = []; log = ''; lastPad = ''; alive = true;
            const w = worker = new Worker('openwing_core.js');
            w.onmessage = ({ data }) => {
                if (w !== worker) return;
                if (data instanceof ArrayBuffer) {
                    const b = new Uint8Array(data);
                    if (b[0] === 0x7b) { texts.push(new TextDecoder().decode(b)); if (texts.length > 100) texts.shift(); }
                    else { states.push(b); if (states.length > 60) states.shift(); }
                } else if (data.log !== undefined) { log = (log + data.log + '\n').slice(-4000); console.log('core: ' + data.log); }
                else if (data.stopped !== undefined) { alive = false; code = data.stopped; }
            };
            w.onerror = (e) => { log += e.message + '\n'; alive = false; code = -1; };
            w.postMessage({ start: list, obstacles });
        },
        stop() { if (worker) worker.terminate(); worker = null; alive = false; },
        send: post,
        states() {   // everything since the last call, in one buffer
            const out = new Uint8Array(states.length * PACKET);
            states.forEach((s, i) => out.set(s, i * PACKET));
            states = [];
            return out.buffer;
        },
        texts() { const t = texts.join('\n'); texts = []; return t; },
        alive: () => alive,
        exitCode: () => code,
        log: () => log,
    };
    return api;
})();
