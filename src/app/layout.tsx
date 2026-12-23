import type { ReactNode } from "react";
import "@fontsource-variable/noto-serif-sc";
import "./style.css";

export const metadata = { title: "睿迄科技 · 健康测评", description:"匿名填写，了解你的健康基线。" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
