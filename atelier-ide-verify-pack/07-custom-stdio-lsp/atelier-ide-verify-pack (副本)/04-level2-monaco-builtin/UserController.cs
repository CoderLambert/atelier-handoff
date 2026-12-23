// Level 2 Monaco Built-in: C#
namespace Atelier.Verify;

public record UserDto(string Id, string Name);

public sealed class UserController
{
    public UserDto GetDefault() => new("u-1", "Atelier User");
}
