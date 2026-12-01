import Image from "next/image";
import { ThemeToggle } from "@/components/theme-toggle";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-4 py-10">
      <div className="absolute top-3 right-3">
        <ThemeToggle />
      </div>
      <div className="flex items-center gap-3">
        <Image src="/brand/jmave-pin.png" alt="" width={40} height={52} className="h-12 w-auto" priority />
        <span className="flex flex-col leading-none">
          <span className="font-display text-3xl tracking-wide">J-MAVE CARS</span>
          <span className="label-caps mt-1 text-muted-foreground">Booking</span>
        </span>
      </div>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
