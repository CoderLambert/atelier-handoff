# Level 2 Monaco Built-in: Ruby
class Greeter
  attr_reader :name

  def initialize(name)
    @name = name
  end

  def call
    "Hello, #{@name} from Ruby!"
  end
end

puts Greeter.new("Atelier").call
