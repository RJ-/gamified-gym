"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIn } from "@/components/check-in";
import { codeFromScan } from "@/lib/checkin/code";

export function CheckInFromLink() {
  // undefined = not read yet; null = no code in the link.
  const [code, setCode] = useState<string | null | undefined>(undefined);
  const read = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (read.current === undefined) {
      read.current = codeFromScan(window.location.hash.slice(1));
      // Drop the code from the address so a reload doesn't send it again.
      if (window.location.hash) history.replaceState(null, "", window.location.pathname);
    }
    const found = read.current;
    const id = setTimeout(() => setCode(found), 0);
    return () => clearTimeout(id);
  }, []);

  if (code === undefined) return <div className="card muted">Checking in...</div>;
  return <CheckIn codeFromLink={code ?? undefined} />;
}
