"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const db_1 = require("../config/db");
const env_1 = require("../config/env");
const models_1 = require("../models");
async function updateBrandInfo() {
    (0, env_1.validateEnv)();
    await (0, db_1.connectDatabase)();
    const address = 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth, Dist - Mandsaur, M.P. - 458880';
    const phone = '+91 7693945313, 8435324237';
    const email = 'suddhanta9@gmail.com';
    await models_1.Organization.updateMany({}, { $set: { email, phone, address } });
    await models_1.BusinessSettings.updateMany({}, { $set: { logoUrl: '/logo.jpg', email, phone, address } });
    await models_1.Plant.updateOne({ code: 'PLT-01' }, {
        $set: {
            address: 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth',
            city: 'Mandsaur',
            state: 'Madhya Pradesh',
            pincode: '458880',
            phone,
            email,
        },
    });
    const imageMap = {
        'MILK-COW-1L': '/images/products/milk.jpg',
        'MILK-BUF-1L': '/images/products/milk.jpg',
        'PAN-MAL-500G': '/images/products/paneer.jpg',
        'CURD-MAT-1KG': '/images/products/curd.jpg',
        'GHEE-COW-500': '/images/products/ghee.jpg',
        'BUT-WHT-250G': '/images/products/butter.jpg',
        'CHH-MAS-500': '/images/products/lassi.jpg',
        'LAS-KES-250': '/images/products/lassi.jpg',
        'SWT-PED-500G': '/images/products/peda.jpg',
        'SWT-GLB-1KG': '/images/products/gulab-jamun.jpg',
    };
    for (const [sku, url] of Object.entries(imageMap)) {
        await models_1.Product.updateOne({ sku }, { $set: { images: [url] } });
    }
    console.log('Updated Organization, BusinessSettings, Plant PLT-01, and Product images in MongoDB!');
    await (0, db_1.disconnectDatabase)();
}
updateBrandInfo().catch((err) => {
    console.error('Failed to update brand info:', err);
    process.exit(1);
});
