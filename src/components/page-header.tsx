export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="mb-5">
      <h1 className="text-2xl leading-tight font-bold tracking-tight md:text-3xl">{title}</h1>
      {description ? <p className="mt-1.5 text-muted-foreground">{description}</p> : null}
    </header>
  );
}
