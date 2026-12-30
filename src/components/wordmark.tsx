import Image from "next/image";
import Link from "next/link";

export function Wordmark() {
  return (
    <Link className="dc-wordmark" href="/">
      <Image src="/pilot-mark.svg" width={40} height={40} alt="" />
      <span>DentalChat <b>Pilot</b></span>
    </Link>
  );
}
