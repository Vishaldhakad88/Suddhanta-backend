"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cloudinary = void 0;
exports.uploadImageAsset = uploadImageAsset;
const fs_1 = __importDefault(require("fs"));
const cloudinary_1 = require("cloudinary");
function __importDefault(mod) { return (mod && mod.__esModule) ? mod : { "default": mod }; }
Object.defineProperty(exports, "cloudinary", { enumerable: true, get: function () { return cloudinary_1.v2; } });
const env_1 = require("./env");
if ((0, env_1.isCloudinaryConfigured)()) {
    cloudinary_1.v2.config({
        cloud_name: env_1.env.cloudinaryCloudName,
        api_key: env_1.env.cloudinaryApiKey,
        api_secret: env_1.env.cloudinaryApiSecret,
    });
}
async function uploadImageAsset(filePath, folder = 'suddhanta-dairy') {
    if ((0, env_1.isCloudinaryConfigured)()) {
        try {
            const result = await cloudinary_1.v2.uploader.upload(filePath, {
                folder,
                resource_type: 'auto',
            });
            return { url: result.secure_url, provider: 'cloudinary' };
        }
        finally {
            fs_1.default.promises.unlink(filePath).catch(() => { });
        }
    }
    // Fallback to local served upload URL when Cloudinary credentials are pending configuration
    const filename = filePath.split(/[/\\]/).pop() || '';
    return { url: `/uploads/${filename}`, provider: 'local' };
}
