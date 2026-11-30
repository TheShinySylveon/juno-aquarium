import * as THREE from 'three';

/**
 * Generates a tileable procedural underwater caustic texture on an HTML5 canvas.
 */
export function createCausticTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  // Layered glowing Voronoi-like caustic web arcs
  const cells = 22;
  const points: Array<{ x: number; y: number }> = [];
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < cells; i++) {
    points.push({ x: rand() * size, y: rand() * size });
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let d1 = 1e9;
      let d2 = 1e9;

      for (let i = 0; i < points.length; i++) {
        let dx = Math.abs(x - points[i].x);
        let dy = Math.abs(y - points[i].y);
        if (dx > size * 0.5) dx = size - dx;
        if (dy > size * 0.5) dy = size - dy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
        } else if (dist < d2) {
          d2 = dist;
        }
      }

      // Bright ridge where d2 - d1 approaches 0 (cell borders)
      const edge = Math.max(0, 1 - (d2 - d1) / 24);
      const sharp = Math.pow(edge, 3.2);
      const glow = Math.pow(edge, 1.4) * 0.28;
      const v = Math.min(255, Math.floor((sharp * 0.9 + glow) * 255));

      const idx = (y * size + x) * 4;
      data[idx] = Math.floor(v * 0.72);
      data[idx + 1] = Math.floor(v * 0.96);
      data[idx + 2] = v;
      data[idx + 3] = v;
    }
  }

  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.2, 1.3);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a soft radial contact shadow texture for grounding the aquarium stand.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.12,
    size / 2,
    size / 2,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a crisp circular Martian orbital emblem texture for Juno's chestplate.
 */
export function createMartianEmblemTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;

  // Deep violet inner badge backing
  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.fillStyle = '#2b1d52';
  ctx.fill();

  // Outer glowing cyan ring
  ctx.beginPath();
  ctx.arc(cx, cy, 102, 0, Math.PI * 2);
  ctx.strokeStyle = '#53f3ff';
  ctx.lineWidth = 10;
  ctx.stroke();

  // Inner orange Martian planet disc
  ctx.beginPath();
  ctx.arc(cx, cy, 42, 0, Math.PI * 2);
  ctx.fillStyle = '#ff6b3d';
  ctx.fill();

  // Tilted orbital ring crossing the planet
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.42);
  ctx.beginPath();
  ctx.ellipse(0, 0, 80, 26, 0, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.restore();

  // Small orbiting moon dot
  ctx.beginPath();
  ctx.arc(cx + 66, cy - 32, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#6cf7ff';
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a subtle concentric shockwave ring texture for glass taps.
 */
export function createTapRippleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;

  // Primary bright outer shockwave ring
  const grad1 = ctx.createRadialGradient(cx, cy, 78, cx, cy, 122);
  grad1.addColorStop(0, 'rgba(130, 240, 255, 0)');
  grad1.addColorStop(0.55, 'rgba(205, 250, 255, 0.92)');
  grad1.addColorStop(0.78, 'rgba(120, 232, 255, 0.45)');
  grad1.addColorStop(1, 'rgba(120, 232, 255, 0)');
  ctx.fillStyle = grad1;
  ctx.fillRect(0, 0, size, size);

  // Secondary inner ring
  const grad2 = ctx.createRadialGradient(cx, cy, 42, cx, cy, 70);
  grad2.addColorStop(0, 'rgba(255, 255, 255, 0)');
  grad2.addColorStop(0.55, 'rgba(255, 195, 165, 0.55)');
  grad2.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad2;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}


/**
 * Generates a tileable fine sandy/pebble aquarium substrate texture so the tank
 * floor feels organically grounded under the scrolling caustics.
 */
export function createSubstrateTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Rich underwater sand-slate base
  ctx.fillStyle = '#294957';
  ctx.fillRect(0, 0, size, size);

  // Subtle sand dune ripples
  for (let y = 0; y < size; y += 8) {
    const wave = Math.sin((y / size) * Math.PI * 8) * 10;
    ctx.fillStyle = wave > 0 ? 'rgba(135, 195, 205, 0.055)' : 'rgba(10, 24, 34, 0.075)';
    ctx.fillRect(0, y, size, 5);
  }

  // Deterministic pseudo-random gravel & fine pebbles
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 1.9;
    const tone = rand();
    ctx.fillStyle =
      tone < 0.35
        ? 'rgba(18, 36, 48, 0.42)'
        : tone < 0.72
          ? 'rgba(72, 114, 128, 0.36)'
          : 'rgba(148, 178, 176, 0.28)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 160; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 2.5 + rand() * 5.2;
    const ry = rx * (0.62 + rand() * 0.35);
    const angle = rand() * Math.PI;
    const shade = rand();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle =
      shade < 0.33
        ? 'rgba(30, 52, 66, 0.55)'
        : shade < 0.68
          ? 'rgba(66, 94, 108, 0.48)'
          : 'rgba(132, 152, 146, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3.2, 1.6);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}
