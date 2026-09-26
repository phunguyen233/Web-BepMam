import { resolveImageUrl } from "../../api/imageHelper";

// Ask Cloudinary for a resized, auto-format image instead of the multi-MB original PNG
export const optimizeImage = (hinh_anh: string | undefined, width: number) => {
  const url = resolveImageUrl(hinh_anh);
  if (url.includes("res.cloudinary.com") && url.includes("/upload/")) {
    return url.replace("/upload/", `/upload/f_auto,q_auto,w_${width}/`);
  }
  return url;
};

export const hasImage = (hinh_anh?: string) => !!(hinh_anh && hinh_anh.trim());
