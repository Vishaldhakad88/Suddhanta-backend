"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const mongodb_1 = require("mongodb");
async function initRs() {
    const client = new mongodb_1.MongoClient('mongodb://127.0.0.1:27017/?directConnection=true');
    await client.connect();
    const admin = client.db('admin');
    try {
        const status = await admin.command({ replSetGetStatus: 1 });
        console.log('Replica set already initialized:', status.set);
    }
    catch {
        console.log('Initializing single-node replica set rs0...');
        await admin.command({
            replSetInitiate: {
                _id: 'rs0',
                members: [{ _id: 0, host: '127.0.0.1:27017' }],
            },
        });
        // Wait up to 10s for PRIMARY election
        for (let i = 0; i < 20; i++) {
            await new Promise((r) => setTimeout(r, 500));
            const hello = await admin.command({ hello: 1 });
            if (hello.isWritablePrimary) {
                console.log('Replica set rs0 is PRIMARY and ready!');
                break;
            }
        }
    }
    await client.close();
}
initRs().catch((err) => {
    console.error('Failed to initialize replica set:', err);
    process.exit(1);
});
