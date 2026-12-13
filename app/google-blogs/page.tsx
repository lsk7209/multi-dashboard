import type { Metadata } from "next";
import { AppHeader } from "../components/app-header";
import { getSiteInventory } from "../lib/site-inventory-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Google 블로그 | 멀티 대시보드",
  description: "Google Blogger 사이트와 관리 화면을 확인합니다.",
};

export default function GoogleBlogsPage() {
  const inventory = getSiteInventory();
  const blogs = inventory?.sites.filter(site =>
    site.platform === "blogger" || site.domain.endsWith(".blogspot.com"),
  ) ?? [];
  const knownBlog = {
    domain: "dashcamcompare.blogspot.com",
    title: "차량용품·블랙박스·충전용품 비교노트",
    url: "https://dashcamcompare.blogspot.com/",
    adminUrl: "https://www.blogger.com/blog/posts/8400532213353452140",
  };
  const otherBlogs = blogs.filter(blog => blog.domain !== knownBlog.domain);

  return (
    <main className="dashboard-shell servers-page workspace-page">
      <AppHeader active="google-blogs" eyebrow="GOOGLE BLOGGER" title="Google 블로그" />
      <section className="panel" aria-labelledby="blogger-sites-title">
        <h2 id="blogger-sites-title">확인된 블로그</h2>
        <ul>
          <li>
            <strong>{knownBlog.title}</strong>{" "}
            <a href={knownBlog.url} target="_blank" rel="noreferrer">사이트 열기 ↗</a>{" "}
            <a href={knownBlog.adminUrl} target="_blank" rel="noreferrer">Blogger에서 관리 ↗</a>
          </li>
          {otherBlogs.map(blog => (
            <li key={blog.domain}>
              <strong>{blog.domain}</strong>{" "}
              <a href={blog.url} target="_blank" rel="noreferrer">사이트 열기 ↗</a>
            </li>
          ))}
        </ul>
        <p>블로그 확인 2026. 12. 14. · 사이트 인벤토리 갱신 시 추가 Blogger 사이트를 표시합니다.</p>
      </section>
    </main>
  );
}
