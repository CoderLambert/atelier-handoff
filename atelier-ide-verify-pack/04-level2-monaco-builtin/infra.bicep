// Level 2 Monaco Built-in: Bicep
param location string = resourceGroup().location
param appName string = 'atelier-demo'

output endpoint string = 'https://${appName}.${location}.example.com'
