import Link from "next/link";
import { buttonClass } from "./button";
import { Card } from "./card";
import { Icon, type IconName } from "./icon";

type EmptyStateProps = { icon: IconName; text: string; action?: { href: string; label: string } };

export function EmptyState({ icon, text, action }: EmptyStateProps) {
  return (
    <Card className="flex flex-col items-start gap-4 p-6">
      <Icon name={icon} className="size-8 text-mute" />
      <p className="max-w-prose text-mute">{text}</p>
      {action ? (
        <Link href={action.href} className={buttonClass("primary")}>
          {action.label}
        </Link>
      ) : null}
    </Card>
  );
}
