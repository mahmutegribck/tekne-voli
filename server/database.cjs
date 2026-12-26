'use strict';

const { mkdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

// url verilirse o PostgreSQL sunucusuna bağlanır. Verilmezse kurulum istemeyen gömülü PostgreSQL (PGlite) directory
// klasöründe çalışır; 'memory://' kaydı yalnızca bellekte tutar. Aynı klasörü iki sunucu birden açmamalıdır.
module.exports = async function openDatabase({ url, directory }) {
    const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
    if (url) {
        const { Pool } = require('pg');
        const pool = new Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 10_000 });
        // Boştaki bağlantının kopması sunucuyu kapatmasın; sonraki sorgu yeni bağlantı açar.
        pool.on('error', error => console.error('Veritabanı bağlantısı koptu:', error.message));
        await pool.query(schema);
        return { query: (sql, values) => pool.query(sql, values), close: () => pool.end() };
    }
    const { PGlite } = require('@electric-sql/pglite');
    if (!directory.startsWith('memory://')) mkdirSync(directory, { recursive: true });
    const database = await PGlite.create(directory);
    await database.exec(schema);
    return { query: (sql, values) => database.query(sql, values), close: () => database.close() };
};
