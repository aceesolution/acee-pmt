/** A card opened from the board shows in the `modal` slot, and the board stays as it was behind it. */
export default function BoardLayout({ children, modal }: LayoutProps<"/boards/[id]">) {
  return (
    <>
      {children}
      {modal}
    </>
  );
}
