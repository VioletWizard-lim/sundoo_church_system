import Nav from "@/components/Nav";
import IdleLogout from "@/components/IdleLogout";

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Nav />
      <IdleLogout />
      <main className="container">{children}</main>
    </>
  );
}
