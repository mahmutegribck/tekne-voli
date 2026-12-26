// Tersanedeki döndürülebilir tekne ve parça modelleri.
export const yardModels = (() => {
    const radians = Math.PI / 180;
    function mesh() {
        const faces = [];
        function face(points, color) { faces.push({ points, color }); }
        function rings(rows, color) {
            face([...rows[0]].reverse(), color);
            for (let i = 1; i < rows.length; i++) {
                for (let j = 0; j < rows[i].length; j++) {
                    const k = (j + 1) % rows[i].length;
                    face([rows[i - 1][j], rows[i - 1][k], rows[i][k], rows[i][j]], color);
                }
            }
            face(rows.at(-1), color);
        }
        function box(x, y, z, length, width, height, color) {
            const ring = level => [[x,y,level],[x+length,y,level],[x+length,y+width,level],[x,y+width,level]];
            rings([ring(z), ring(z + height)], color);
        }
        function profile(x, y, sections, color) {
            rings(sections.map(([z, radius]) => Array.from({length: 24}, (_, i) => {
                const a = i * Math.PI / 12;
                return [x + Math.cos(a) * radius,y + Math.sin(a) * radius,z];
            })), color);
        }
        function tube(x, y, z, radius, height, color) {
            profile(x, y, [[z,radius],[z+height,radius]], color);
        }
        return { faces, face, rings, box, tube, profile };
    }

    function boat(length, paint) {
        const model = mesh();
        const { rings, face, box, tube } = model;
        const color = paint ?? ['426e91','387e71','508887','32556e','244866','254663','ad603e','528b92','974947','3f6652','355b79'][length - 8];
        const beam = length === 14 ? 0.70 : 0.53 + (length - 8) * 0.009;
        function hull(y, width) {
            const half = [[-1.13,.64],[-1.09,.79],[-.96,.93],[-.75,1],[-.24,1],[.23,.97],[.55,.81],[.85,.56],[1.05,.31]];
            const outline = [...half.map(([x,w]) => [x,-w]),[1.20,0],...half.reverse()];
            const ring = (scale,z) => outline.map(([x, side]) => [x*scale,y+side*width*scale,z+(x>.8 ? .06 : 0)]);
            rings([ring(.83,-.22),ring(.93,-.12)], '823e34');
            rings([ring(.93,-.12),ring(1,.12)], color);
            rings([ring(1,.12),ring(1,.165)], 'e2dfcf');
            face(ring(.93,.173), length < 10 ? 'a67b55' : '777d77');
            for (const x of [-.94,-.53,.38,.76]) {
                for (const side of [-1,1]) tube(x,y+side*width*(x>.5 ? .51 : .85),.17,.018,.12,'b0b9b7');
            }
            if (length < 10) {
                for (const side of [-.65,-.33,0,.33,.65]) box(-.91,y+side*width,.175,1.58,.009,.006,'69503b');
            }
            box(-.92,y-.08,-.28,.87,.16,.055,'70352b');
            tube(-1.04,y,-.26,.075,.08,'a27d49');
        }
        if (length === 14) {
            hull(-.42,.28); hull(.42,.28);
            box(-1,-.57,.13,1.81,1.14,.07,'737e83');
        } else hull(0,beam);
        if (length === 8) {
            box(-.12,-.14,.18,.24,.28,.23,'924436');
        } else {
            const width = length === 9 ? .43 : .74;
            const height = length === 9 ? .26 : .38 + (length - 10) * .014;
            box(.16,-width/2,.18,.52,width,height,'dedccd');
            box(.14,-width/2-.018,.18+height,.56,width+.036,.052,length === 9 ? 'a54c3d' : 'c5c9bc');
            box(.68,-width*.39,.18+height*.53,.014,width*.78,height*.33,'263f50');
            for (const side of [-1,1]) box(.25,side*width/2-.006,.18+height*.53,.29,.012,height*.33,'273e4c');
            tube(.35,0,.23+height,.022,.22,'adb8b7');
            box(.31,-.14,.43+height,.08,.28,.028,'e0dfce');
        }
        if (length === 15) {
            for (const x of [-.76,-.39]) { tube(x,0,.175,.16,.13,'a9b9b8'); tube(x,0,.301,.126,.008,'3388a0'); }
        } else if (length === 18) {
            for (const x of [-.9,-.57,-.24]) box(x,-.34,.176,.28,.68,.09,'aab5b9');
        } else {
            for (const y of [-.23,.20]) box(-.87,y,.176,.25,.23,.11,length === 17 ? 'c8773d' : '55766b');
        }
        if ([11,12,13,16].includes(length)) {
            box(-.79,-.45,.17,.18,.17,.43,'bd8d35');
            box(-.77,-.43,.59,.56,.12,.083,'dfae42');
        }
        return model.faces;
    }

    function part(kind, level) {
        const { faces, box, tube, rings, profile } = mesh();
        if (kind === 'engine') {
            const color = ['786c61','a64739','745646','a08437','557e63','486e84'][level];
            box(-.83,-.37,-.34,1.65,.74,.18,'303d44');
            box(-.70,-.33,-.17,1.36,.66,.49,color);
            box(-.85,-.22,-.12,.23,.44,.34,'939c99');
            for (let i = 0; i < (level < 3 ? 4 : 6); i++) box(-.65+i*(level < 3 ? .29 : .20),-.26,.32,.17,.52,.13,'333c41');
            for (const side of [-1,1]) box(-.57,side*.39-.04,.04,1.03,.08,.10,'a7ab9f');
            tube(.45,.2,.30,.09,.28,'a9acab');
        } else if (kind === 'propeller') {
            profile(0,0,[[-.34,.08],[-.26,.16],[.14,.19],[.27,.14],[.34,.065]],'c79551');
            for (let i=0; i<3+Math.min(2,level); i++) {
                const a = i * Math.PI * 2 / (3+Math.min(2,level));
                const rotate = ([x,y,z]) => [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),z];
                const blade = [[.09,-.08,0],[.51,-.23,.09],[.88,-.07,.12],[.86,.27,-.08],[.55,.27,-.12],[.14,.09,-.05]];
                rings([-.026,.026].map(offset => blade.map(([x,y,z]) => rotate([x,y,z+offset]))),'c99e61');
            }
        } else if (kind === 'cargo') {
            box(-.8,-.52,-.37,1.6,1.04,.72,'677d87');
            box(-.75,-.48,.35,1.5,.96,.10,'c0cdcc');
            for (const x of [-.61,-.3,.01,.32,.63]) box(x,-.55,-.3,.06,1.10,.70,'94a7ad');
            if (level > 0) box(-.75,-.48,.45,1.5,.96,level * .026,'91a6ad');
        } else if (kind === 'tank') {
            const radius = .46 + level * .027;
            profile(0,0,[[-.47,radius*.72],[-.43,radius*.90],[-.34,radius],[.30,radius],[.40,radius*.93],[.47,radius*.72]],'a2adb1');
            for (const z of [-.25,.21]) tube(0,0,z,radius+.016,.045,'536671');
            for (const x of [-.25,.16]) box(x,-radius*.73,-.52,.12,radius*1.46,.15,'495960');
            tube(.18,0,.43,.09,.14,'a8b6b5');
            tube(.18,0,.56,.125,.055,'d4a75b');
            tube(-.21,.15,.43,.036,.21,'aeb9b7');
        } else if (kind === 'sonar') {
            box(-.72,-.23,-.48,1.44,.46,.96,'33434b');
            box(-.60,-.25,-.31,1.03,.026,.65,'1c6660');
            box(-.55,-.27,-.25,.93,.026,.53,'297e72');
            for (let i = 0; i < 3; i++) box(.52,-.25,-.26+.22*i,.1,.04,.09,'8bb3ad');
            // Ekran, modelin başlangıç açısında öne baksın.
            for (const side of faces) side.points = side.points.map(([x,y,z]) => [-x,-y,z]);
        } else if (kind === 'pinger') {
            tube(0,0,0,.27,.86,'e3b23c');
            for (const z of [-.47,.47]) tube(0,0,z,.20,.12,'39464d');
            for (let i = 0; i < level; i++) tube(0,0,-.24+i*.24,.29,.07,'2f8f86');
            for (const z of [-.6,.6]) tube(0,0,z,.06,.16,'aeb9b7');
        } else if (kind === 'plating') {
            // Bordanın kesiti: ahşap kaburgalar, üstünde her seviyede bir sıra perçinli çelik levha.
            box(-.95,-.02,-.55,1.9,.16,1.10,'8a5a34');
            for (const x of [-.8,-.3,.2,.7]) box(x,.14,-.55,.12,.16,1.10,'6f4527');
            for (let i = 0; i < level; i++) {
                const z = -.53 + i * .265;
                box(-.92,-.30 - i * .012,z,1.84,.10,.25,i % 2 ? '8fa3ae' : 'a7b8c1');
                for (let k = 0; k < 7; k++) box(-.84 + k * .27,-.33 - i * .012,z + .105,.05,.03,.05,'5b6d78');
            }
            // Levhalar, modelin başlangıç açısında öne baksın.
            for (const side of faces) side.points = side.points.map(([x,y,z]) => [-x,-y,z]);
        } else if (kind === 'lamp') {
            const reach = level * .05;
            tube(0,0,-.62,.24,.08,'39464d');
            tube(0,0,-.54,.07,.36,'aeb9b7');
            box(-.36,-.30-reach,-.20,.52,.60+reach*2,.60+reach,'d18b31');
            box(.16,-.25-reach,-.15,.12,.50+reach*2,.50+reach,'39464d');
            box(.28,-.20-reach,-.10,.04,.40+reach*2,.40+reach,level === 3 ? 'e2503c' : 'fdf0b0');
            box(-.30,-.06,.40+reach,.36,.12,.08,'39464d');
        } else {
            for (let i = 0; i <= level; i++) {
                const x = (i % 3 - Math.min(level, 2) / 2) * .42;
                const y = i >= 3 ? .24 : -.24;
                box(x-.14,y-.13,-.55,.12,.27,.48,'314e61');
                box(x+.03,y-.13,-.55,.12,.27,.48,'314e61');
                box(x-.18,y-.19,-.09,.36,.38,.45,'d18b31');
                tube(x,y,.36,.13,.24,'c6a08c');
                tube(x,y,.57,.16,.07,'eeb84a');
            }
        }
        return faces;
    }

    function mount(canvas, initial) {
        const context = canvas.getContext('2d');
        let yaw = 34 * radians, pitch = 31 * radians, faces = initial, drag, spin;
        function render() {
            const { width, height } = canvas;
            context.clearRect(0,0,width,height);
            const scale = Math.min(width / 2.75,height / 2.15);
            const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
            const project = ([x,y,z]) => {
                const rear = sy*x + cy*y;
                return [cy*x-sy*y, -cp*z+sp*rear, cp*rear+sp*z];
            };
            const layers = faces.map(({points,color}) => {
                const path = points.map(project);
                const depth = path.reduce((sum,p) => sum + p[2],0) / path.length;
                return {path,depth,color};
            }).sort((a,b) => a.depth-b.depth);
            for (const {path,color} of layers) {
                const [a,b,c] = path;
                const u = b.map((value,i) => value-a[i]);
                const v = c.map((value,i) => value-a[i]);
                const nx = u[1]*v[2]-u[2]*v[1], ny = u[2]*v[0]-u[0]*v[2], nz = u[0]*v[1]-u[1]*v[0];
                const norm = Math.hypot(nx,ny,nz) || 1;
                const light = (nx*.34 + ny*.60 + nz*.72) * (nz < 0 ? -1 : 1) / norm;
                const brightness = .78 + .27*Math.max(-.55,light);
                const rgb = color.match(/../g).map(channel => Math.round(parseInt(channel,16)*brightness));
                context.fillStyle = `rgb(${rgb.join(',')})`;
                context.strokeStyle = context.fillStyle;
                context.beginPath();
                path.forEach(([x,y], i) => {
                    context[i ? 'lineTo' : 'moveTo'](width/2+x*scale, height*.55+y*scale);
                });
                context.closePath();
                context.fill();
                context.stroke();
            }
        }
        function rotate(x,y) { yaw += x; pitch += y; render(); }
        canvas.addEventListener('pointerdown', event => {
            cancelAnimationFrame(spin);
            drag = [event.clientX,event.clientY];
            canvas.setPointerCapture(event.pointerId);
        });
        canvas.addEventListener('pointermove', event => {
            if (!drag) return;
            rotate((event.clientX-drag[0])*.017,(event.clientY-drag[1])*.017);
            drag = [event.clientX,event.clientY];
        });
        canvas.addEventListener('lostpointercapture', () => { drag = null; });
        canvas.addEventListener('keydown', event => {
            const direction = { ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1] }[event.key];
            if (!direction) return;
            event.preventDefault();
            event.stopPropagation();
            cancelAnimationFrame(spin);
            rotate(direction[0]*.22,direction[1]*.22);
        });
        render();
        // turn verilirse model o kadar radyan dönerek başlangıç açısına yerleşir.
        return (next, turn = 0) => {
            faces = next;
            cancelAnimationFrame(spin);
            if (!turn || matchMedia('(prefers-reduced-motion: reduce)').matches) return render();
            const start = performance.now();
            const step = now => {
                const left = 1 - Math.min(1,Math.max(0,now-start)/900);
                yaw = 34 * radians - turn * left ** 3;
                render();
                if (left) spin = requestAnimationFrame(step);
            };
            step(start);
        };
    }

    return { boat, part, mount };
})();
