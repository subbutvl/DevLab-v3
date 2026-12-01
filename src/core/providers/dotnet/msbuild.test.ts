import { describe, expect, it } from "vitest";
import { dotnetFramework, parseMsBuildProject, solutionProjects } from "./msbuild";

const project = (body: string, sdk = "Microsoft.NET.Sdk") =>
  parseMsBuildProject(`<Project Sdk="${sdk}"><PropertyGroup>${body}</PropertyGroup></Project>`);

describe("dotnetFramework (SPEC-phase-1.md §7)", () => {
  it.each([
    ["Microsoft.NET.Sdk.Web", "", "ASP.NET Core"],
    ["Microsoft.NET.Sdk.BlazorWebAssembly", "", "Blazor"],
    ["Microsoft.NET.Sdk", "<UseMaui>true</UseMaui><OutputType>Exe</OutputType>", ".NET MAUI"],
    ["Microsoft.NET.Sdk", "<UseWPF>true</UseWPF><OutputType>WinExe</OutputType>", "WPF"],
    ["Microsoft.NET.Sdk", "<UseWindowsForms>true</UseWindowsForms>", "WinForms"],
    ["Microsoft.NET.Sdk", "<OutputType>Exe</OutputType>", "Console"],
    ["Microsoft.NET.Sdk", "<OutputType>Library</OutputType>", "Class Library"],
    ["Microsoft.NET.Sdk", "", "Class Library"],
  ])("%s + %s → %s", (sdk, body, label) => {
    expect(dotnetFramework(project(body, sdk))).toBe(label);
  });

  it("detects Blazor from the WebAssembly package", () => {
    const parsed = parseMsBuildProject(
      `<Project Sdk="Microsoft.NET.Sdk.Web"><ItemGroup>
        <PackageReference Include="Microsoft.AspNetCore.Components.WebAssembly" Version="8.0.0" />
      </ItemGroup></Project>`,
    );
    expect(dotnetFramework(parsed)).toBe("Blazor");
  });
});

describe("parseMsBuildProject", () => {
  it("reads target frameworks, assembly name and packages in either form", () => {
    const parsed = parseMsBuildProject(`
      <Project>
        <Sdk Name="Microsoft.NET.Sdk" />
        <PropertyGroup>
          <TargetFrameworks>net8.0;net9.0</TargetFrameworks>
          <AssemblyName>Acme &amp; Co</AssemblyName>
        </PropertyGroup>
        <ItemGroup>
          <PackageReference Version="13.0.3" Include="Newtonsoft.Json" />
          <PackageReference Include='Dapper'><Version>2.1.0</Version></PackageReference>
          <PackageReference Include="NoVersion" />
        </ItemGroup>
      </Project>`);
    expect(parsed.sdk).toBe("Microsoft.NET.Sdk");
    expect(parsed.targetFramework).toBe("net8.0;net9.0");
    expect(parsed.assemblyName).toBe("Acme & Co");
    expect(parsed.packages).toEqual([
      { name: "Dapper", version: "2.1.0", dev: false },
      { name: "Newtonsoft.Json", version: "13.0.3", dev: false },
      { name: "NoVersion", version: "", dev: false },
    ]);
  });

  // As in the Blazor template of .NET SDK 11. Only MSBuild can work these out.
  it("ignores assembly names that are formulas", () => {
    for (const name of ["$(AssemblyName.Replace(' ', '_'))", "Acme.$(Suffix)", "@(Names)"]) {
      const found = project(`<AssemblyName>${name}</AssemblyName>`);
      expect(found.assemblyName).toBeNull();
    }
    expect(project("<AssemblyName>Cash$ (Co)</AssemblyName>").assemblyName).toBe("Cash$ (Co)");
  });

  it("ignores commented-out settings", () => {
    expect(project("<!-- <OutputType>Exe</OutputType> -->").outputType).toBeNull();
  });
});

describe("solutionProjects", () => {
  it("reads .sln project lines and skips solution folders", () => {
    const sln = [
      'Project("{FAE04EC0}") = "Api", "src\\Api\\Api.csproj", "{1}"',
      'Project("{F2A71F9B}") = "Fs", "src\\Fs\\Fs.fsproj", "{2}"',
      'Project("{2150E333}") = "Docs", "Docs", "{3}"',
    ].join("\r\n");
    expect(solutionProjects("App.sln", sln)).toEqual(["src/Api/Api.csproj", "src/Fs/Fs.fsproj"]);
  });

  it("reads .slnx and resolves paths relative to the solution", () => {
    const slnx = `<Solution><Folder Name="/src/"><Project Path="Api/Api.csproj" /></Folder></Solution>`;
    expect(solutionProjects("src/App.slnx", slnx)).toEqual(["src/Api/Api.csproj"]);
  });

  it("drops references outside the project", () => {
    const sln = 'Project("{X}") = "Out", "..\\..\\Other\\Other.csproj", "{1}"';
    expect(solutionProjects("App.sln", sln)).toEqual([]);
  });
});
