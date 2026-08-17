import { useEffect, useState } from "react";

// Below this width the app shell switches from the fixed 280px desktop sidebar
// to an overlay drawer - comfortably covers 9:16 phones in portrait (iPhone/Android ~360-430px).
const MOBILE_BREAKPOINT = 768;

export default function useIsMobile(breakpoint: number = MOBILE_BREAKPOINT): boolean {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < breakpoint);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < breakpoint);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [breakpoint]);

  return isMobile;
}
