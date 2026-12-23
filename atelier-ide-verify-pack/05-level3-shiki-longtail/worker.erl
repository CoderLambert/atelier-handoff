%% Level 3 Shiki Long-Tail: Erlang
-module(worker).
-export([start/1]).

start(Name) ->
    io:format("Worker ~s started~n", [Name]).
