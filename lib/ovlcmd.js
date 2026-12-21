let cmd = [];
let func = [];
function ovlcmd(_0xb2effa, _0x22ab5b) {
  let _0x4d21f6 = _0xb2effa;
  if (!_0x4d21f6.classe) {
    _0x4d21f6.classe = "Autres";
  }
  if (!_0x4d21f6.react) {
    _0x4d21f6.react = "🎐";
  }
  if (!_0x4d21f6.desc) {
    _0x4d21f6.desc = "Aucune description";
  }
  if (!_0x4d21f6.alias) {
    _0x4d21f6.alias = [];
  }
  if (typeof _0x4d21f6.isfunc === "undefined") {
    _0x4d21f6.isfunc = false;
  }
  _0x4d21f6.fonction = _0x22ab5b;
  if (_0x4d21f6.isfunc === true) {
    func.push(_0x4d21f6);
  } else {
    cmd.push(_0x4d21f6);
  }
  return _0x4d21f6;
}
module.exports = {
  ovlcmd: ovlcmd,
  Module: ovlcmd,
  cmd: cmd,
  func: func
};