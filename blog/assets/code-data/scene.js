// A fixed room in metres. Change the camera pose independently from the furniture.
(() => {
  const demo = document.getElementById('room-study');
  if (!demo) return;
  const canvas = demo.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const [track, table] = demo.querySelectorAll('input');
  const [eyeLabel, tableLabel] = demo.querySelectorAll('output');
  const navy = '#294655';
  let eye = 0, offset = 0, length = 0;
  const distance = 5.8;
  const height = 1.66;
  const tilt = 0.087;
  const cos = Math.cos(tilt), sin = Math.sin(tilt);

  // Perspective camera aimed along the slider toward the centre of the set.
  function project([x, y, z]) {
    const side = (distance*x - eye*z) / length;
    const forward = (eye*(eye-x) + distance*(distance-z)) / length;
    const up = y - height;
    const scale = 755 / (cos*forward - sin*up);
    return [480 + scale*side, 250 - scale*(cos*up + sin*forward)];
  }

  function polygon(points, fill, stroke) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  function face(points, color, stroke) {
    polygon(points.map(project), color, stroke);
  }
  function plane(x, z, w, d, y, color) {
    face([[x,y,z],[x+w,y,z],[x+w,y,z+d],[x,y,z+d]],color);
  }
  function front(x, y, z, w, h, color) {
    face([[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z]],color);
  }
  function box(x, y, z, w, h, d, [main, top, edge]) {
    const end = x+w, high = y+h, near = z+d;
    front(x,y,near,w,h,main);
    const side = eye<x ? x : eye>end ? end : null;
    if (side !== null) {
      face([[side,y,z],[side,y,near],[side,high,near],[side,high,z]],edge);
    }
    if (high < height) plane(x,z,w,d,high,top);
    if (y > height) plane(x,z,w,d,y,edge);
  }
  function disk(x,y,z,r,color,vertical = false) {
    face(Array.from({length:40}, (_,i) => {
      const a = Math.PI*i/20;
      return [x+r*Math.cos(a),y+(vertical?r*Math.sin(a):0),z+(vertical?0:r*Math.sin(a))];
    }),color);
  }
  function room() {
    const oak = ['#b36c42','#edb47b','#885039'];
    const dark = ['#45474a','#756552','#333537'];
    const moss = ['#29766f','#52998d','#235b59'];
    const jade = ['#408b80','#73af9d','#286861'];
    const ivory = ['#e5d6b9','#fff0d8','#c2af91'];
    // Open front wall. Walls, trim, and plank floor.
    ctx.fillStyle = '#f8f3ec';
    ctx.fillRect(0,0,960,500);
    front(-3.4,0,-2,6.8,3.55,'#f1eadb');
    for (const x of [-3.4,3.4]) {
      face([[x,0,-2],[x,3.55,-2],[x,3.55,3.4],[x,0,3.4]],x>0?'#e3ddd1':'#d1d9d5');
      face([[x,0,-2],[x,.1,-2],[x,.1,3.4],[x,0,3.4]],'#b5aea1');
    }
    front(-3.4,0,-2,6.8,.1,'#c9bca9');
    plane(-3.4,-2,6.8,5.4,0,'#dfc5a5');
    for (let i=0;i<17;i++) plane(-3.4+i*.4,-2,.012,5.4,.001,'#ccae8f');
    // Window and landscape.
    front(.65,.77,-1.99,2.25,2.05,'#9fa9a3');
    front(.7,.82,-1.98,2.15,1.95,'#c3dfe3');
    front(.7,.82,-1.97,2.15,.69,'#91b5a6');
    for (const [x,y,r] of [[.99,1.39,.28],[1.36,1.44,.38],[1.82,1.36,.22],[2.47,1.45,.36]]) {
      disk(x,y,-1.96,r,'#91b5a6',true);
    }
    for (const x of [.7,1.74,2.79]) front(x,.82,-1.95,.06,1.95,'#fffaf1');
    front(.7,2.06,-1.94,2.15,.052,'#fffaf1');
    box(.57,.74,-2,2.41,.075,.23,ivory);
    // Framed print on the rear wall.
    front(-2.05,1.44,-1.99,1.87,1.34,'#87593c');
    front(-2,1.49,-1.98,1.77,1.24,'#fff9ea');
    front(-1.91,1.58,-1.97,1.59,1.06,'#cddfdc');
    disk(-.89,2.27,-1.96,.25,'#db7c47',true);
    face([[-1.91,1.58,-1.95],[-1.91,1.85,-1.95],[-1.44,2.24,-1.95],[-.55,1.58,-1.95]],'#407970');
    face([[-1.58,1.58,-1.94],[-.64,2.04,-1.94],[-.32,1.91,-1.94],[-.32,1.58,-1.94]],navy);
    // Rug, then the furniture from back to front.
    plane(-2.32,-.65,4.64,2.83,.01,'#b8a28a');
    plane(-2.32,-.68,4.64,2.82,.02,'#fbf1d9');
    for (let i=0;i<10;i++) plane(-2.28,-.57+.284*i,4.56,.018,.021,'#dcc8a7');
    plane(-2.65,-1.87,3.38,1.39,.025,'rgba(70,50,30,.18)');
    for(const x of [-2.45,.33]) box(x,0,-.89,.11,.22,.11,dark);
    box(-2.62,.18,-1.88,3.22,.27,1.16,moss);
    box(-2.62,.44,-1.89,3.22,.72,.29,moss);
    for(const x of [-2.34,-.995]) box(x,.43,-1.59,1.32,.22,.83,jade);
    for(const x of [-2.63,.34]) box(x,.34,-1.88,.27,.5,1.17,moss);
    box(-2.14,.65,-1.58,.56,.43,.19,['#d78a48','#f9c98e','#b36d3d']);
    // Standing lamp.
    disk(2.17,.02,-.77,.315,'#726b5a');
    box(2.15,.03,-.79,.04,1.77,.04,dark);
    box(1.91,1.53,-1.02,.52,.45,.5,['#f6ca79','#ffe8ac','#d39a4a']);
    // Moving table with two books. Keep the books fixed to its local coordinates.
    plane(offset-.79,.39,1.65,.92,.03,'rgba(66,45,26,.18)');
    for (const z of [.48,1.07]) for(const dx of [-.64,.55]) box(offset+dx,.03,z,.09,.44,.09,dark);
    box(offset-.77,.45,.36,1.54,.11,.92,oak);
    box(offset-.43,.56,.67,.5,.055,.36,[navy,'#3e7186','#274351']);
    box(offset-.38,.615,.7,.43,.048,.31,ivory);
  }
  function update() {
    eye = Number(track.value);
    offset = Number(table.value);
    length = Math.hypot(eye, distance);
    const pos = x => x === 0 ? '居中' : (x < 0 ? '左 ' : '右 ') + Math.abs(x).toFixed(1) + ' m';
    for(const [el,out,x] of [[track,eyeLabel,eye],[table,tableLabel,offset]]) {
      out.value = pos(x);
      el.setAttribute('aria-valuetext', pos(x));
    }
    room();
  }
  track.addEventListener('input', update);
  table.addEventListener('input', update);
  demo.querySelector('button').addEventListener('click', () => {
    track.value = track.defaultValue;
    table.value = table.defaultValue;
    update();
  });
  update();
})();
