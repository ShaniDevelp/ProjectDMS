import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://www.bayyan.online/", changeFrequency: "monthly", priority: 1 },
    { url: "https://www.bayyan.online/download", changeFrequency: "monthly", priority: 0.5 },
  ];
}
