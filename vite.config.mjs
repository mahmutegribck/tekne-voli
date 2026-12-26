import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Klasik betikler, manifest, CSS ve çalışma anında yüklenen görseller Vite'ın
// bağımlılık taramasına girmez; aynı göreli yollarla kopyalanır.
const shared = join(dirname(fileURLToPath(import.meta.url)), 'shared');

// Sunucuyla ortak betikler tarayıcıya kök adresten sunulur.
function serveSharedScripts() {
    return {
        name: 'serve-shared-scripts',
        apply: 'serve',
        configureServer(server) {
            server.middlewares.use(async (request, response, next) => {
                const name = request.url.match(/^\/([\w-]+\.js)(?:\?|$)/)?.[1];
                if (!name || !existsSync(join(shared, name))) return next();
                response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
                response.end(await readFile(join(shared, name)));
            });
        }
    };
}

function copyRuntimeFiles() {
    let root, outDir;
    return {
        name: 'copy-runtime-files',
        apply: 'build',
        configResolved(config) {
            root = config.root;
            outDir = resolve(config.root, config.build.outDir);
        },
        async closeBundle() {
            const html = await readFile(join(root, 'index.html'), 'utf8');
            const files = [...html.matchAll(/<(?:script|link) vite-ignore [^>]*?(?:src|href)="([^"?]+)/g)].map(match => match[1]);
            for (const [folder, extension] of [['assets/images', '.webp'], ['assets/fonts', '']]) {
                for (const name of await readdir(join(root, folder))) if (name.endsWith(extension)) files.push(`${folder}/${name}`);
            }
            for (const file of files) {
                await mkdir(dirname(join(outDir, file)), { recursive: true });
                const source = existsSync(join(root, file)) ? root : shared;
                await copyFile(join(source, file), join(outDir, file));
            }
        }
    };
}

// Vite, derlediği game.css bağlantısını <head> sonuna ekler. Tailwind sınıfları
// oyun stillerini ezebilsin diye bağlantı app.css'in önüne alınır.
function keepStyleOrder() {
    return {
        name: 'keep-style-order',
        apply: 'build',
        transformIndexHtml: {
            order: 'post',
            handler(html) {
                const bundled = html.match(/[ \t]*<link rel="stylesheet" crossorigin [^>]*>\r?\n?/)?.[0];
                const appCss = /[ \t]*<link [^>]*href="assets\/css\/app\.css"[^>]*>/;
                if (!bundled || !appCss.test(html)) throw new Error('game.css veya app.css bağlantısı bulunamadı.');
                return html.replace(bundled, '').replace(appCss, link => `    ${bundled.trim()}\n${link}`);
            }
        }
    };
}

export default defineConfig({
    // Oyun /oyun2 gibi bir alt dizinde de sunulur.
    base: './',
    root: 'client',
    publicDir: false,
    plugins: [serveSharedScripts(), keepStyleOrder(), copyRuntimeFiles()],
    build: {
        outDir: '../dist',
        emptyOutDir: true,
        rolldownOptions: {
            output: {
                // Kopyalanan görsellerle aynı yolu kullanarak çift dosyayı önler.
                assetFileNames: ({ names }) => names[0]?.endsWith('.webp') ? 'assets/images/[name][extname]' : 'assets/[name]-[hash][extname]'
            }
        }
    },
    server: {
        // Oyun API'si için ayrı terminalde `node server.cjs` çalışmalıdır.
        proxy: { '/api': 'http://localhost:3000' }
    }
});
