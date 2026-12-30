import * as T from "three";
import { arenaWidth as w, arenaHeight as h, cornerWidth, cornerDepth, bayWidth, bayDepth, gateLanes, spawnRows } from "../protocol.ts";

const left = (w - bayWidth) / 2;
const top = [[0,cornerDepth],[cornerWidth,cornerDepth],[cornerWidth,0],[left,0],[left,bayDepth],
  [w-left,bayDepth],[w-left,0],[w-cornerWidth,0],[w-cornerWidth,cornerDepth],[w,cornerDepth]];
export const outline = [...top, ...top.slice().reverse().map(([x,y]) => [x,h-y])];
const colors = [
  ["#293b49", "#94bbca", "#143d4c", "#55cbca"],
  ["#254962", "#b0e2f0", "#103555", "#91e5ff"],
  ["#5c4034", "#f6c685", "#193638", "#50beaf"],
  ["#302342", "#d18bec", "#211639", "#ad64ef"],
];

function deckTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = w * 2;
  canvas.height = h * 2;
  const c = canvas.getContext("2d")!;
  c.scale(2, 2);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  function draw(index: number) {
    const [base, ink] = colors[index];
    c.save();
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);
    // Cast concrete panels, expansion joints and worn aggregate.
    let seed = 9284;
    const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
    for (let x = 0; x < w; x += 80) for (let y = 0; y < h; y += 80) {
      c.fillStyle = random() > .5 ? "#ffffff06" : "#0000000b";
      c.fillRect(x, y, 80, 80);
      c.strokeStyle = "#030d173f";
      c.strokeRect(x, y, 80, 80);
      c.fillStyle = ink + "55";
      c.fillRect(x - 3, y - 1, 6, 2);
      c.fillRect(x - 1, y - 3, 2, 6);
    }
    for (let i = 0; i < 55000; i++) {
      c.fillStyle = i % 2 ? "#07132122" : "#ffffff0b";
      c.fillRect(random() * w, random() * h, random() * 5, 1.5);
    }
    // Asphalt flanks and junctions, with paired wheel tracks.
    for (const { y, name } of gateLanes) {
      c.save();
      c.translate(0, y);
      c.fillStyle = "#08111b55";
      c.fillRect(0, -64, w, 128);
      for (const side of [-1,1]) {
        c.fillStyle = ink + "55";
        c.fillRect(0, side * 61, w, 2);
        c.fillStyle = "#03081029";
        c.fillRect(0, side * 23 - 6, w, 12);
      }
      c.fillStyle = "#ffe5a750";
      for (let x = 0; x < w; x += 60) c.fillRect(x, -2, 28, 4);
      c.font = "900 32px monospace";
      c.textAlign = "center";
      c.fillStyle = ink + "a0";
      c.fillText(name.toUpperCase() + "  //  0" + (y < h / 2 ? 1 : 2), w / 2, -80);
      c.restore();
    }
    c.translate(w / 2, h / 2);
    for (const [i,color] of ["#59baff","#ffe16b"].entries()) {
      c.save();
      c.translate(-w/2,0);
      const light = c.createLinearGradient(0,0,265,0);
      light.addColorStop(0,color+"69");
      light.addColorStop(1,color+"00");
      c.fillStyle = light;
      c.fillRect(0,-h/2,265,h);
      c.strokeStyle = color + "85";
      c.lineWidth = 3;
      for (const row of spawnRows) {
        c.beginPath();
        c.arc(104, row*h-h/2, 38, .65, Math.PI*2-.65);
        c.stroke();
      }
      // Anchor both lane markings to the base objective.
      c.strokeStyle = color + "80";
      c.lineWidth = 5;
      for (const side of [-1, 1]) {
        c.beginPath();
        c.moveTo(362, side*70);
        c.lineTo(443, side*151);
        c.lineTo(443, side*240);
        c.lineTo(504, side*301);
        c.lineTo(617, side*301);
        c.stroke();
      }
      c.beginPath();
      c.arc(304, 0, 80, 0, Math.PI * 2);
      c.fillStyle = color + "29";
      c.fill();
      c.stroke();
      c.fillStyle = color;
      c.font = "900 22px monospace";
      c.textAlign = "center";
      c.fillText("NEXUS", 304, 109);
      c.fillRect(6,-h/2,7,h);
      c.rotate(-Math.PI/2);
      c.font = "900 27px monospace";
      c.textAlign = "center";
      c.fillText(i ? "EMBER BASE" : "VOLT BASE",0,50);
      c.restore();
      c.rotate(Math.PI);
    }
    c.strokeStyle = ink+"6b";
    c.setLineDash([12,10]);
    c.beginPath(); c.moveTo(0,-h/2); c.lineTo(0,h/2); c.stroke();
    c.setLineDash([]);
    c.fillStyle = "#121c2ae6";
    for (const r of [130,108,72]) {
      c.beginPath(); c.arc(0,0,r,0,Math.PI*2);
      c.strokeStyle = r === 72 ? "#ffba5377" : ink+"99";
      c.lineWidth = r === 108 ? 5 : 2;
      if (r === 130) c.fill();
      c.stroke();
    }
    for (let i=0; i<32; i++) {
      c.rotate(Math.PI/16);
      c.fillStyle = i%4 ? ink+"88" : "#ffbc56";
      c.fillRect(-2,110,4,i%4 ? 7 : 18);
    }
    c.restore();
    c.save();
    c.beginPath();
    for (const [x,y] of outline) c.lineTo(x,y);
    c.closePath();
    c.lineWidth = 19; c.strokeStyle = "#111e28"; c.stroke();
    c.lineWidth = 12; c.strokeStyle = "#ffc36a"; c.setLineDash([14,12]); c.stroke();
    c.restore();
    texture.needsUpdate = true;
  }
  return { texture, draw };
}

function water() {
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time:{value:0}, deep:{value:new T.Color()}, crest:{value:new T.Color()} },
    vertexShader: `
      varying vec2 p, screen;
      void main(){
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        screen=gl_Position.xy;
      }`,
    fragmentShader: `
      varying vec2 p, screen;
      uniform float time;
      uniform vec3 deep, crest;
      float hash(vec2 a){ return fract(sin(dot(a,vec2(43.17,91.7)))*13758.54); }
      float noise(vec2 a){
        vec2 i=floor(a), f=fract(a);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
      }
      void main(){
        vec2 q=vec2(p.x-p.y,p.x+p.y)*.008;
        float swell=noise(q+time*.13);
        float wave=noise(q*vec2(1.6,7.)+vec2(swell,time*.65));
        float glint=smoothstep(.69,.97,wave)*swell;
        float alpha=1.-smoothstep(.62,1.2,length(p/vec2(1180.,920.)));
        alpha*=1.-smoothstep(.82,1.,max(abs(screen.x),abs(screen.y)));
        gl_FragColor=vec4(mix(deep,crest,.17*swell+glint*.52),alpha);
        #include <colorspace_fragment>
      }`,
  });
  const sea = new T.Mesh(new T.PlaneGeometry(3400,3200), material);
  sea.rotation.x = -Math.PI/2;
  sea.position.y = -45;
  return sea;
}

export function harbor() {
  const root = new T.Group();
  const sea = water();
  const deck = deckTexture();
  const shape = new T.Shape(outline.map(([x,y]) => new T.Vector2(x-w/2,h/2-y)));
  const geometry = new T.ShapeGeometry(shape);
  const pos = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i=0;i<pos.count;i++) uv.setXY(i, pos.getX(i)/w+.5, pos.getY(i)/h+.5);
  const floor = new T.Mesh(geometry, new T.MeshLambertMaterial({map:deck.texture}));
  floor.rotation.x = -Math.PI/2;
  floor.receiveShadow = true;
  const base = new T.Mesh(new T.ExtrudeGeometry(shape,{depth:58,bevelEnabled:false}),
    new T.MeshLambertMaterial({color:"#172939"}));
  base.rotation.x = -Math.PI/2;
  base.position.y = -59;
  root.add(base,floor,sea);

  // Batch the quay supports, running lights and offshore gantries by material.
  const batches = new Map<string,T.Matrix4[]>();
  const transform = new T.Object3D();
  function box(color:string,x:number,y:number,z:number,dx:number,dy:number,dz:number,angle=0) {
    transform.position.set(x-w/2,y > 5 ? y*.7 : y,z-h/2);
    transform.rotation.z = angle;
    transform.scale.set(dx,dy,dz);
    transform.updateMatrix();
    if (!batches.has(color)) batches.set(color,[]);
    batches.get(color)!.push(transform.matrix.clone());
  }
  for (const [i,[x,z]] of outline.entries()) {
    const [u,v] = outline[(i+1)%outline.length];
    const count = Math.ceil(Math.hypot(u-x,v-z)/85);
    for (let j=0;j<count;j++) {
      const px=x+(u-x)*j/count, pz=z+(v-z)*j/count;
      box("#41505c",px,-21,pz,15,45,15);
      box("#ffce7d",px,2,pz,10,4,10);
    }
  }
  for (const x of [225,w-225]) for (const z of [120,h-120]) {
    const sign=x<w/2 ? 1 : -1;
    box("#162430",x,-32,z,98,32,82);
    for(const d of [-1,1]) box("#bb6227",x+d*23,26,z,10,82,20,-d*.24);
    box("#455464",x,71,z,48,20,33);
    box("#ffce7d",x,74,z+17,30,9,2);
    box("#de8735",x+sign*36,89,z,168,10,14);
    box("#bb6227",x+sign*36,103,z,168,5,9);
    for(let i=0;i<10;i++) box("#de8735",x+sign*(i*16-36),96,z,3,20,6,i%2?.8:-.8);
    box("#17232e",x+sign*106,52,z,3,53,3);
    box("#ffce7d",x+sign*106,14,z,10,10,8);
    box("#ff654c",x-sign*45,110,z,6,8,6);
  }
  const cube=new T.BoxGeometry();
  for (const [color, matrices] of batches) {
    const material=color.startsWith("#ff") ? new T.MeshBasicMaterial({color}) : new T.MeshLambertMaterial({color});
    const mesh=new T.InstancedMesh(cube,material,matrices.length);
    matrices.forEach((m,i)=>mesh.setMatrixAt(i,m));
    root.add(mesh);
  }
  // The wind picks up as each lane opens. One draw call for the whole squall.
  const streaks = new Float32Array(850 * 6);
  const drops = new T.BufferGeometry();
  const lines = new T.BufferAttribute(streaks, 3).setUsage(T.DynamicDrawUsage);
  drops.setAttribute("position", lines);
  const mist = new T.LineSegments(drops, new T.LineBasicMaterial({
    color: "#bbebff", transparent: true, opacity: .25, depthWrite: false,
  }));
  mist.frustumCulled = false;
  for (let i=0; i<streaks.length; i+=6) {
    streaks[i] = Math.random()*2500-1250;
    streaks[i+2] = Math.random()*1800-900;
  }
  const origins = streaks.slice();
  root.add(mist);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  return {
    root,
    draw(index:number) {
      deck.draw(index);
      mist.material.color.set(colors[index][1]);
      sea.material.uniforms.deep.value.set(colors[index][2]);
      sea.material.uniforms.crest.value.set(colors[index][3]);
    },
    animate(time: number, open: number) {
      mist.visible = !reduced.matches && open > 0;
      if (reduced.matches) return;
      sea.material.uniforms.time.value = time/1000;
      if (!open) return;
      const count = open === 1 ? 360 : 850;
      drops.setDrawRange(0, count * 2);
      for (let i=0;i<count*6;i+=6) {
        const y = 450 - ((time * .55 + i*173.7) % 450);
        const x = origins[i] - y * .42;
        streaks[i] = x;
        streaks[i+2] = origins[i+2] - y * .28;
        streaks[i+1] = y;
        streaks[i+3] = x + 6;
        streaks[i+4] = y - 14;
        streaks[i+5] = streaks[i+2] + 4;
      }
      lines.needsUpdate = true;
    },
  };
}
