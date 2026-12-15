import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// All tabs use one server. Compare and replace synchronously after reading the
// request body so a concurrent import can never overwrite a newer collection.
export function sharedLibrary(dataDir) {
  return {
    name: 'diaflex-shared-library',
    apply: 'serve',
    config: () => ({ define: { 'import.meta.env.DIAFLEX_SHARED_LIBRARY': 'true' } }),
    configureServer(server) {
      const dir = path.join(dataDir ?? path.join(server.config.root, '.diaflex-data'), 'libraries');
      const file = path.join(dir, 'shared.excalidrawlib');
      server.middlewares.use('/__diaflex/storage/library', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        const send = (code, data) => {
          res.statusCode = code;
          res.end(JSON.stringify(data));
        };
        try {
          if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
            return send(403, {error:'Local requests only'});
          let update;
          if (req.method === 'POST') {
            if (req.headers['content-type'] !== 'application/json') return send(415, {});
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            update = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const items = update.libraryItems;
            if (!Array.isArray(items) || items.some(i => !i?.id || !Array.isArray(i.elements) || !i.elements.length)
              || new Set(items.map(i => i.id)).size !== items.length) return send(400, {error:'Invalid library'});
          } else if (req.method !== 'GET') return send(405, {});
          const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'))
            : {libraryItems: [], revision: 0};
          if (!Array.isArray(current.libraryItems)) throw Error('Unreadable library');
          if (!update) return send(200, current);
          if (current.revision !== update.revision) return send(409, current);
          const next = {
            type:'excalidrawlib', version:2, source:'Diaflex',
            collection:current.collection || randomUUID(), revision:current.revision + 1,
            libraryItems:update.libraryItems,
          };
          fs.mkdirSync(dir, {recursive:true});
          const temp = file + '.tmp-' + randomUUID();
          fs.writeFileSync(temp, JSON.stringify(next));
          fs.renameSync(temp, file);
          send(200, {collection:next.collection});
          server.ws.send({type:'custom', event:'diaflex:library', data:next.revision});
        } catch (error) {
          send(500, {error:String(error)});
        }
      });
    },
  };
}
