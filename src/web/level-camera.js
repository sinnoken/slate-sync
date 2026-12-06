// 水平儀的相機開關：同一時間只開一個串流。
// getUserMedia 還在等（權限視窗、系統對話框讓頁面暫時進背景）時再呼叫 open() 不會重開第二次；
// 等待中呼叫 close()，串流回來時立刻關掉，不在背景佔住相機。
// getUserMedia 與 show 由呼叫端傳入，方便在 Node 測試。
export function cameraController(getUserMedia, show) {
  var stream = null, pending = null, want = false;
  function stopTracks(s) { s.getTracks().forEach(function (tr) { tr.stop(); }); }
  return {
    // 回傳串流；已關掉（等待中被 close）時回傳 null。失敗時 reject 原本的錯誤。
    open: function () {
      want = true;
      if (stream) return Promise.resolve(stream);
      if (pending) return pending;
      pending = getUserMedia().then(function (s) {
        pending = null;
        if (!want) { stopTracks(s); return null; }
        stream = s; show(s); return s;
      }, function (e) { pending = null; throw e; });
      return pending;
    },
    close: function () {
      want = false;
      if (stream) { stopTracks(stream); stream = null; show(null); }
    },
    active: function () { return !!stream; }
  };
}

// 串流開了幾秒後判斷畫面：'none'（沒有影格或沒在播放）、'dark'（全黑，例如選到深度鏡頭或鏡頭被遮住）或 'ok'。
// frames：這段時間收到的影格數，瀏覽器不支援計數時為 null；luma：縮小取樣的平均亮度（0–255），量不到時為 null。
export function pictureState(p) {
  if (!p.width || p.paused || p.frames === 0) return 'none';
  if (p.luma !== null && p.luma < 4) return 'dark';
  return 'ok';
}
