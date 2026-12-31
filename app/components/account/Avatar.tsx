import { User } from "lucide-react";
import { initial } from "./initial.ts";
import s from "./account.module.css";

/** Decoration only: the name is always given in words beside it. The provider's picture isn't loaded. */
export function Avatar({ name }: { name: string }) {
  return (
    <span className={s.avatar} aria-hidden="true">
      {initial(name) || <User />}
    </span>
  );
}
