/**
 * 同じダイアログ ID のインスタンスが複数マウントされたときに、
 * 実際に描画・操作するインスタンスを1つに絞るための所有権管理。
 *
 * 例: チャンネル編集ダイアログの中にも同じチャンネルのメニューがあり、
 * そこから同じ ID の編集ダイアログがもう1つマウントされる。
 * 所有権がないインスタンスは描画せず、閉じる要求も出さないことで、
 * 開いた直後に内側のインスタンスが閉じてしまう問題を防ぐ。
 */
export function createDialogOwnership() {
  const owners = new Map<string, object>();

  return {
    /** 所有権が空いていれば取得する。既に自分が所有していればそのまま成功。 */
    claim(id: string, token: object): boolean {
      const owner = owners.get(id);
      if (owner && owner !== token) return false;
      owners.set(id, token);
      return true;
    },

    ownerOf(id: string): object | undefined {
      return owners.get(id);
    },

    /** 自分が所有している場合だけ解放する。 */
    release(id: string, token: object): void {
      if (owners.get(id) === token) {
        owners.delete(id);
      }
    },
  };
}
