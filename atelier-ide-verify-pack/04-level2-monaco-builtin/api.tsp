// Level 2 Monaco Built-in: TypeSpec
import "@typespec/http";
using TypeSpec.Http;

model ExtensionStatus {
  id: string;
  enabled: boolean;
}

@route("/extensions")
interface Extensions {
  @get list(): ExtensionStatus[];
}
