import { v2 as cloudinary } from 'cloudinary';
import { env, isCloudinaryConfigured } from './env';

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: env.cloudinaryCloudName,
    api_key: env.cloudinaryApiKey,
    api_secret: env.cloudinaryApiSecret,
  });
}

export async function uploadImageAsset(
  filePath: string,
  folder = 'suddhanta-dairy'
): Promise<{ url: string; provider: 'cloudinary' | 'local' }> {
  if (isCloudinaryConfigured()) {
    const result = await cloudinary.uploader.upload(filePath, {
      folder,
      resource_type: 'image',
    });
    return { url: result.secure_url, provider: 'cloudinary' };
  }
  // Fallback to local served upload URL when Cloudinary credentials are pending configuration
  const filename = filePath.split(/[/\\]/).pop() || '';
  return { url: `/uploads/${filename}`, provider: 'local' };
}

export { cloudinary };
