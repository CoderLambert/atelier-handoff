# Level 2 Monaco Built-in: Elixir
defmodule Atelier.Pipeline do
  def run(items) do
    items
    |> Enum.map(&String.upcase/1)
    |> Enum.join(", ")
  end
end
