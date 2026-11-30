import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      // Serves the workspace Models/ directory at /Models/* in dev and preview,
      // and copies the 3 runtime 3D models + web PNG textures into dist/Models on build.
      {
        name: 'serve-local-models',
        configureServer(server) {
          const modelsDir = path.resolve(__dirname, 'Models');
          server.middlewares.use('/Models', (req, res, next) => {
            if (!req.url) return next();
            const cleanUrl = decodeURIComponent(req.url.split('?')[0]);
            const filePath = path.resolve(modelsDir, '.' + cleanUrl);
            if (!filePath.startsWith(modelsDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
              return next();
            }
            const ext = path.extname(filePath).toLowerCase();
            const mimeMap: Record<string, string> = {
              '.glb': 'model/gltf-binary',
              '.gltf': 'model/gltf+json',
              '.fbx': 'application/octet-stream',
              '.tga': 'image/x-tga',
              '.png': 'image/png',
              '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg',
              '.webp': 'image/webp',
            };
            res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
            fs.createReadStream(filePath).pipe(res);
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distModels = path.resolve(__dirname, 'dist', 'Models');
          const srcModels = path.resolve(__dirname, 'Models');
          const runtimeFiles = [
            'overwatch_2_-_juno_uravity.glb',
            'winton.glb',
            path.join('Juno', 'Juno OW2.fbx'),
            path.join(
              'overwatch-ii-juno-freshman-teo-mihn',
              'source',
              'Raw Files',
              'Juno Freshman Teo Minh.fbx',
            ),
          ];
          for (const rel of runtimeFiles) {
            const src = path.join(srcModels, rel);
            if (fs.existsSync(src)) {
              const dest = path.join(distModels, rel);
              fs.mkdirSync(path.dirname(dest), {recursive: true});
              fs.copyFileSync(src, dest);
            }
          }
          const webTextures = path.join(srcModels, 'web_textures');
          if (fs.existsSync(webTextures)) {
            fs.cpSync(webTextures, path.join(distModels, 'web_textures'), {
              recursive: true,
              force: true,
            });
          }
          const decorDir = path.join(srcModels, 'decor');
          if (fs.existsSync(decorDir)) {
            fs.cpSync(decorDir, path.join(distModels, 'decor'), {
              recursive: true,
              force: true,
            });
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three/examples/jsm/loaders/FBXLoader') || id.includes('node_modules/fflate')) {
              return 'three-fbx';
            }
            if (id.includes('node_modules/three')) {
              return 'three-core';
            }
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
              return 'react-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
