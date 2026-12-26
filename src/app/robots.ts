import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/", "/welcome", "/download"], disallow: ["/login", "/signup", "/accept/", "/billing", "/super"] }, sitemap: "https://www.bayyan.online/sitemap.xml" };
}
