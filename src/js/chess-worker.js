// Runs the search off the main thread. Gets { id, moves, level }, answers with the chosen move.
importScripts('chess-engine.min.js');

onmessage = function (e) {
  var engine = self.ChessEngine;
  var pos = new engine.Position();
  e.data.moves.forEach(function (text) { pos.make(pos.find(text)); });
  var answer = engine.think(pos, e.data.level);
  answer.move = engine.uci(answer.move);
  answer.id = e.data.id;
  postMessage(answer);
};
